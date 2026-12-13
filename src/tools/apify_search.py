# -*- coding: utf-8 -*-
import re
from concurrent.futures import ThreadPoolExecutor

# Apify aborts the actor run server-side after this long, so an overrunning
# scrape stops consuming credit. Kept below the Scout's 90 s budget for Apify.
ACTOR_TIMEOUT_SECS = 75


class ApifySearch:
    """
    Social media OSINT via Apify Actors.
    Covers Instagram and TikTok (profile + keyword search).
    Free tier ~$5/month compute credit. LinkedIn and Twitter/X require paid plan.
    Requires APIFY_API_TOKEN to be configured.
    """

    def search(self, target: str, api_token: str) -> list:
        """
        Run social media OSINT for *target*.
        Returns list of {title, link, snippet, category} dicts.
        """
        if not api_token:
            return []

        try:
            from apify_client import ApifyClient
        except ImportError:
            print("   [Apify] apify-client not installed — run: pip install apify-client")
            return []

        client   = ApifyClient(api_token)
        username = self._extract_username(target)
        name     = target.strip()
        jobs = []
        if username:
            jobs.append((self._search_instagram, username))
            jobs.append((self._search_tiktok_profile, username))
        # TikTok keyword search (works with full name or any query string)
        jobs.append((self._search_tiktok_query, name))

        # Each actor run takes tens of seconds; run them together so the pass
        # costs as long as the slowest one, not the sum.
        with ThreadPoolExecutor(max_workers=len(jobs), thread_name_prefix="apify") as pool:
            futures = [pool.submit(fn, client, arg) for fn, arg in jobs]
        results = [item for future in futures for item in future.result()]

        print(f"   [Apify] {len(results)} social results for '{target}'")
        return results

    # ── helpers ────────────────────────────────────────────────────────────────

    def _handle_matches_query(self, query: str, handle: str) -> bool:
        """Return True if handle shares a 3-char substring with the search query."""
        q = re.sub(r"[^a-z0-9]", "", query.lower())
        h = re.sub(r"[^a-z0-9]", "", handle.lower())
        if len(q) < 3:
            return True
        for i in range(len(q) - 2):
            if q[i:i+3] in h:
                return True
        return False

    def _extract_username(self, target: str) -> str:
        """Derive a probable username from an email, full name, or bare word."""
        # From email: john.doe@company.com → john.doe
        m = re.search(r"([^@\s]+)@", target)
        if m:
            return re.sub(r"[^a-z0-9_.]", "", m.group(1).lower())
        # Bare word (no spaces, no @) — treat as-is
        if " " not in target and "@" not in target:
            return target.strip()
        # Full name: "John Doe" → "johndoe"
        parts = target.strip().split()
        if len(parts) >= 2:
            return (parts[0] + parts[-1]).lower()
        return target.strip()

    def _run_actor(self, client: object, actor_id: str, run_input: dict) -> list:
        """Run an Apify Actor synchronously and return dataset items (fail-silent)."""
        try:
            run = client.actor(actor_id).call(
                run_input=run_input,
                timeout_secs=ACTOR_TIMEOUT_SECS,
                wait_secs=ACTOR_TIMEOUT_SECS + 5,
            )
            if not run:
                return []
            return list(client.dataset(run["defaultDatasetId"]).iterate_items())
        except Exception as e:
            print(f"   [Apify] Actor {actor_id} error: {e}")
            return []

    # ── per-platform methods ───────────────────────────────────────────────────

    def _search_instagram(self, client: object, username: str) -> list:
        """Instagram profile lookup by username (apify~instagram-profile-scraper)."""
        items = self._run_actor(
            client,
            "apify/instagram-profile-scraper",
            {
                "usernames": [username],
            },
        )
        results = []
        for item in items[:1]:
            handle = item.get("username") or username
            parts  = []
            if item.get("fullName"):        parts.append(f"Name: {item['fullName']}")
            if item.get("biography"):       parts.append(item["biography"][:120])
            if item.get("followersCount"):  parts.append(f"Followers: {item['followersCount']}")
            if item.get("followingCount"):  parts.append(f"Following: {item['followingCount']}")
            if item.get("postsCount"):      parts.append(f"Posts: {item['postsCount']}")
            if item.get("isPrivate"):       parts.append("Private account")
            # Skip if no real profile data was returned (account likely doesn't exist)
            if not parts:
                continue
            results.append({
                "title":     f"Instagram: @{handle}",
                "link":      f"https://www.instagram.com/{handle}/",
                "snippet":   " | ".join(parts),
                "category":  "SOCIAL_MEDIA_PERSONAL",
                "image_url": item.get("profilePicUrl") or item.get("profilePicUrlHD") or "",
            })
        return results

    def _search_tiktok_profile(self, client: object, username: str) -> list:
        """TikTok profile scrape by username (clockworks~tiktok-profile-scraper)."""
        items = self._run_actor(
            client,
            "0FXVyOXXEmdGcV88a",
            {
                "profiles":              [username],
                "profileScrapeSections": ["videos"],
                "profileSorting":        "latest",
                "resultsPerPage":        3,
                "shouldDownloadVideos":  False,
                "shouldDownloadCovers":  False,
                "shouldDownloadAvatars": False,
            },
        )
        results = []
        handle  = username
        for item in items[:1]:
            meta   = item.get("authorMeta") or {}
            handle = meta.get("name") or username
            parts  = []
            if meta.get("nickName"):  parts.append(f"Display: {meta['nickName']}")
            if meta.get("signature"): parts.append(meta["signature"][:100])
            if meta.get("fans"):      parts.append(f"Followers: {meta['fans']}")
            if meta.get("heart"):     parts.append(f"Likes: {meta['heart']}")
            # Skip if no real profile data was returned (account likely doesn't exist)
            if not parts:
                continue
            results.append({
                "title":    f"TikTok: @{handle}",
                "link":     f"https://www.tiktok.com/@{username}",
                "snippet":  " | ".join(parts),
                "category": "SOCIAL_MEDIA_PERSONAL",
            })
        # Extract individual video data (description + hashtags) for richer OSINT
        for item in items:
            desc     = (item.get("text") or "").strip()
            hashtags = [h.get("name") for h in (item.get("hashtags") or []) if h.get("name")]
            if not desc and not hashtags:
                continue
            likes       = (item.get("stats") or {}).get("diggCount", 0)
            video_url   = item.get("webVideoUrl") or f"https://www.tiktok.com/@{handle}"
            snippet_parts = []
            if hashtags:   snippet_parts.append(f"Hashtags: {', '.join(hashtags)}")
            if likes:      snippet_parts.append(f"Likes: {likes}")
            if desc:       snippet_parts.append(desc[:120])
            results.append({
                "title":    f"TikTok Video (@{handle}): {desc[:60] or ', '.join(hashtags[:3])}",
                "link":     video_url,
                "snippet":  " | ".join(snippet_parts),
                "category": "SOCIAL_MEDIA_PERSONAL",
            })
        return results

    def _search_tiktok_query(self, client: object, name: str) -> list:
        """TikTok keyword search (clockworks~tiktok-scraper)."""
        items = self._run_actor(
            client,
            "GdWCkxBtKWOsKjdch",
            {
                "searchQueries":        [name],
                "searchSection":        "",
                "maxProfilesPerQuery":  3,
                "resultsPerPage":       3,
                "shouldDownloadVideos": False,
                "shouldDownloadCovers": False,
            },
        )
        results     = []
        seen_handles = set()
        for item in items:
            meta   = item.get("authorMeta") or {}
            handle = meta.get("name") or ""
            if not handle or handle in seen_handles:
                continue
            if not self._handle_matches_query(name, handle):
                continue   # discard unrelated accounts
            seen_handles.add(handle)
            parts = []
            if meta.get("nickName"):  parts.append(f"Display: {meta['nickName']}")
            if meta.get("signature"): parts.append(meta["signature"][:100])
            if meta.get("fans"):      parts.append(f"Followers: {meta['fans']}")
            results.append({
                "title":    f"TikTok Search: @{handle}",
                "link":     f"https://www.tiktok.com/@{handle}",
                "snippet":  " | ".join(parts) if parts else f"TikTok result for '{name}'",
                "category": "SOCIAL_MEDIA_REALTIME",
            })
            if len(results) >= 2:
                break
        return results

