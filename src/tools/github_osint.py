import time
import requests
from typing import Optional


class GitHubOSINT:
    """OSINT tool that searches GitHub for public profile and repository information."""

    BASE_URL = "https://api.github.com"

    def search(self, query: str, token: str = "", max_results: int = 3) -> list:
        """
        Search GitHub for users matching *query* and return OSINT-formatted results.
        Returns a list of {title, link, snippet, category} dicts compatible with GoogleSearch output.
        Works anonymously (60 req/h) or with a token (5000 req/h).
        """
        headers = {"Accept": "application/vnd.github+json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"

        results = []

        try:
            # 1. Find users matching the query
            search_resp = requests.get(
                f"{self.BASE_URL}/search/users",
                params={"q": query, "per_page": min(max_results, 5)},
                headers=headers,
                timeout=10,
            )

            if search_resp.status_code == 403:
                print("   [GitHub] Rate limit reached or access forbidden — skipping")
                return []
            if search_resp.status_code == 422:
                print(f"   [GitHub] Query invalid: '{query}' — skipping")
                return []
            if not search_resp.ok:
                print(f"   [GitHub] Search failed: HTTP {search_resp.status_code}")
                return []

            users = search_resp.json().get("items", [])

            for user in users[:max_results]:
                username = user.get("login", "")
                if not username:
                    continue

                # 2. Fetch full profile
                profile = self._get_profile(username, headers)
                if profile:
                    results.extend(self._profile_to_osint(profile))

                # 3. Fetch top repos
                repos = self._get_repos(username, headers)
                if repos:
                    results.append(self._repos_to_osint(username, repos, profile))

                # Buffer for unauthenticated requests to avoid rate limit
                if not token:
                    time.sleep(0.5)

        except Exception as e:
            print(f"   [GitHub] Error searching '{query}': {e}")

        print(f"   [GitHub] {len(results)} results for '{query}'")
        return results

    # ─── Internal helpers ────────────────────────────────────────────────────

    def _get_profile(self, username: str, headers: dict) -> Optional[dict]:
        try:
            resp = requests.get(
                f"{self.BASE_URL}/users/{username}", headers=headers, timeout=10
            )
            if resp.ok:
                return resp.json()
        except Exception:
            pass
        return None

    def _get_repos(self, username: str, headers: dict) -> list:
        try:
            resp = requests.get(
                f"{self.BASE_URL}/users/{username}/repos",
                params={"sort": "updated", "per_page": 5},
                headers=headers,
                timeout=10,
            )
            if resp.ok:
                return resp.json()
        except Exception:
            pass
        return []

    def _profile_to_osint(self, profile: dict) -> list:
        username = profile.get("login", "")
        name = profile.get("name") or username
        bio = profile.get("bio") or ""
        company = profile.get("company") or ""
        location = profile.get("location") or ""
        email = profile.get("email") or ""
        blog = profile.get("blog") or ""

        parts = []
        if bio:
            parts.append(f"Bio: {bio}")
        if company:
            parts.append(f"Company: {company.strip('@')}")
        if location:
            parts.append(f"Location: {location}")
        if email:
            parts.append(f"Email: {email}")
        if blog:
            parts.append(f"Website: {blog}")
        parts.append(
            f"Repos: {profile.get('public_repos', 0)} | Followers: {profile.get('followers', 0)}"
        )

        return [
            {
                "title": f"GitHub Profile: {name} (@{username})",
                "link": profile.get("html_url", f"https://github.com/{username}"),
                "snippet": " | ".join(parts),
                "category": "PROFESSIONAL_SOCIAL",
            }
        ]

    def _repos_to_osint(self, username: str, repos: list, profile: Optional[dict]) -> dict:
        name = (profile or {}).get("name") or username
        repo_names = [r.get("name", "") for r in repos[:5]]
        languages = list({r.get("language") for r in repos if r.get("language")})
        topics: list = []
        for r in repos:
            topics.extend(r.get("topics", []))
        topics = list(set(topics))[:6]

        parts = [f"Repos: {', '.join(repo_names)}"]
        if languages:
            parts.append(f"Languages: {', '.join(languages)}")
        if topics:
            parts.append(f"Topics: {', '.join(topics)}")

        return {
            "title": f"GitHub Activity: {name} — {len(repos)} repositories",
            "link": f"https://github.com/{username}?tab=repositories",
            "snippet": " | ".join(parts),
            "category": "TECHNICAL_PORTFOLIO",
        }
