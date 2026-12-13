<p align="center">
  <img src="dashboard/public/LogoSpear.png" alt="SpearHead Logo" width="500">
</p>
<p align="center">
    <em>Multi-Agent System for Spear Phishing Research & Defense</em>
</p>
<p align="center">
    <img src="https://img.shields.io/badge/Python-3.10+-3776AB?style=flat&logo=python&logoColor=white">
    <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat&logo=nextdotjs&logoColor=white">
    <img src="https://img.shields.io/badge/Neo4j-Graph_DB-008CC1?style=flat&logo=neo4j&logoColor=white">
    <img src="https://img.shields.io/badge/License-MIT-22c55e?style=flat">
    <img src="https://img.shields.io/badge/Status-Active-orange?style=flat">
</p>

> **ETHICAL & LEGAL NOTICE** — SpearHead is designed exclusively for **authorized security testing, academic research, and defensive cybersecurity training**. Using this tool against real targets without explicit written authorization is illegal and strictly prohibited.

---

## Overview

**SpearHead** is a research platform that automates the full OSINT-to-phishing-email lifecycle using a **multi-agent architecture**, LLMs, and a **Neo4j knowledge graph**. Specialized agents collaborate in a pipeline to gather intelligence, profile targets, and generate realistic social engineering simulations — enabling Blue Teams and security researchers to test and improve their defenses.

### Use Cases

| Mode | Description |
|------|-------------|
| `academic` | University / institutional cybersecurity research |
| `red_team` | Authorized penetration testing under a signed statement of work |
| `blue_team` | SOC analyst training with realistic phishing samples |
| `awareness` | Employee education through simulated phishing exercises |
| `threat_intel` | Social engineering TTP analysis for threat modeling |

---

## Architecture

```
Dashboard (Next.js :3000)
  └─ REST + WebSocket ──► FastAPI (src/api.py :8000)
        ├─ Background thread ──► run_pipeline()
        │     ├─ ScoutAgent      — OSINT collection (10+ sources)
        │     ├─ ProfilerAgent   — Entity extraction → Neo4j graph
        │     ├─ AttackAgent     — RAG from graph → phishing emails (LLM)
        │     ├─ ReviewerAgent   — Quality scoring & detector analysis
        │     └─ ReportingAgent  — HTML/PDF report [Pro]
        └─ SpearDetector  — Standalone email analysis endpoint
```

---

## Features

### Agents

- **ScoutAgent** — OSINT across 10+ sources: web search (Google via Decodo, DuckDuckGo fallback) plus full-page extracts of the top public results, GitHub, Wayback Machine, WHOIS, DNS, crt.sh, Hunter.io, HIBP, and Apify (Instagram, TikTok). Temperature: `0.3`.
- **ProfilerAgent** — Extracts entities (Person, Email, Company, Website, Location, Topic, Username…) into a Neo4j graph; infers email address patterns from org domains; enriches nodes with OSINT evidence; respects annotations from previous runs. Temperature: `0.1`.
- **AttackAgent** — Generates up to 3 spear-phishing variations per target using 3 persuasion angles (Authority, Rapport, Opportunity) via Graph RAG. Temperature: `0.85`.
- **ReviewerAgent** — Scores realism 0–10, identifies detection vectors, and provides improved subject/body. Temperature: `0.2`.

### Dashboard

- Real-time WebSocket log console with search (Ctrl+F) and 2000-entry cap
- Interactive force-directed + radial knowledge graph
- Multi-select mode: drag to select nodes, then delete in bulk
- Graph export: PNG screenshot, CSV (nodes + edges zip), or GEXF (Gephi-compatible)
- Node annotations: Confirmed / False Positive / Needs Review (persisted in Neo4j)
- Annotation filter: show all / confirmed / needs review / false positive
- Confidence filter: ALL / MED+ / HIGH (Person nodes always visible)
- Generate email directly from any graph node (right-click → Generate Email)
- Side-by-side variation comparison (up to 3 attack angles)
- Engagement Context panel: org name, type, known domains, scope notes
- Deep Search toggle for extended OSINT depth
- Cancel Pipeline button (best-effort, stops before next target in batch)
- Run history with search, PDF download [Pro], and HTML report viewer
- Standalone email phishing analyzer (Entropy or AI mode)
- Fullscreen mode, label toggle, radial layout, and minimap

### LLM Providers

| Provider | Key variable | Model variable | Default model |
|----------|-------------|----------------|---------------|
| Ollama (local) | `OLLAMA_BASE_URL` | `OLLAMA_MODEL` | `llama3` |
| Google Gemini | `GEMINI_API_KEY` | `GEMINI_MODEL` | `gemini-2.0-flash` |
| Anthropic Claude | `ANTHROPIC_API_KEY` | `ANTHROPIC_MODEL` | `claude-sonnet-4-6` |
| OpenAI | `OPENAI_API_KEY` | `OPENAI_MODEL` | `gpt-4o` |

Set `LLM_PROVIDER` to `local`, `gemini`, `claude`, or `openai`. The LLM retries up to 3 times with 1s / 5s / 15s backoff on transient errors.

### OSINT Tools

| Tool | Key required | What it finds |
|------|-------------|---------------|
| Web search | — (DuckDuckGo) · `DECODO_API_KEY` (optional, Google) | Web profiles, job history, mentions, conference talks |
| Decodo page extracts | `DECODO_API_KEY` (optional, $5 free credit) | Full text (Markdown) of the top public pages for the Profiler |
| GitHub | `GITHUB_TOKEN` (optional, 5000 req/h vs 60) | Public repos, languages, topics, bio |
| Wayback Machine | — | Archived URLs (domain targets only) |
| WHOIS | — | Domain registrant, registrar, dates (domain targets only) |
| DNS | — | MX, TXT (SPF/DMARC), A records (domain targets only) |
| crt.sh | — | Subdomains via Certificate Transparency (domain targets only) |
| HIBP (domain) | — | Data breaches for an org domain — no key needed |
| HIBP (email) | `HIBP_API_KEY` (optional, paid) | Individual email breach + paste lookup |
| Hunter.io | `HUNTER_API_KEY` (optional, 25/mo free) | Corporate email addresses and patterns |
| Apify | `APIFY_API_TOKEN` (optional) | Instagram + TikTok profiles |

---

## Project Structure

```
SpearHead/
├── src/
│   ├── agents/             # Pipeline agents
│   │   ├── scout_agent.py
│   │   ├── profiler_agent.py
│   │   ├── attack_agent.py
│   │   ├── reviewer_agent.py
│   │   └── base_agent.py
│   ├── core/               # Shared infrastructure
│   │   ├── config.py       # .env loader
│   │   ├── graph_db.py     # Neo4j abstraction with injection protection
│   │   ├── llm_provider.py # Multi-provider LLM interface + retry
│   │   ├── logger.py       # WebSocket-forwarding logger
│   │   ├── use_case.py     # Use-case registry & prompt context
│   │   └── exceptions.py   # Typed exception hierarchy
│   ├── tools/              # OSINT integrations
│   │   ├── google_search.py   # DuckDuckGo backend + shared result filters
│   │   ├── decodo_client.py   # Decodo Web Data API client
│   │   ├── decodo_search.py   # Google SERP via Decodo
│   │   ├── page_enricher.py   # Full-page extracts of top results
│   │   ├── github_osint.py
│   │   ├── hunter_search.py
│   │   ├── wayback_search.py
│   │   ├── whois_search.py
│   │   ├── dns_lookup.py
│   │   ├── crt_search.py
│   │   ├── hibp_search.py
│   │   └── apify_search.py
│   ├── defenses/
│   │   └── detector.py     # SpearDetector (entropy + keyword + AI)
│   ├── api.py              # FastAPI app + all REST/WS endpoints
│   └── main_pipeline.py    # Pipeline orchestrator
├── models/Prompts/         # LLM system prompts (YAML)
├── dashboard/              # Next.js operational dashboard (port 3000)
├── landing/                # Next.js marketing site (standalone repo)
├── results/                # Pipeline output (JSON, HTML, checkpoints)
├── docker-compose.yml      # Neo4j container (also used by full-stack Compose)
├── Dockerfile              # Backend image
├── requirements.txt
└── .env.example
```

---

## Getting Started

### Prerequisites

- **Option A (Docker):** Docker Desktop — nothing else needed.
- **Option B (manual):** Python 3.10+, Node.js 20+, Docker Desktop (for Neo4j).
- An LLM: Ollama running locally, or an API key for Gemini / Claude / OpenAI.

### Option A — Docker Compose (recommended)

The fastest way to get running. No Python venv or Node.js installation needed on the host.

```bash
git clone https://github.com/ismaellaya/SpearHead.git
cd SpearAI
cp .env.example .env
# Edit .env — set GEMINI_API_KEY or adjust OLLAMA_BASE_URL
docker compose up --build
```

All three services start together. Open `http://localhost:3000` once the services are healthy.

> **Ollama on a local host:** Docker containers can't reach `localhost`. Use:
> - Mac / Windows (Docker Desktop): `OLLAMA_BASE_URL=http://host.docker.internal:11434`
> - Linux: `OLLAMA_BASE_URL=http://172.17.0.1:11434`

```bash
# Stop (data is preserved in ./data/neo4j and ./results)
docker compose down

# Wipe everything including graph data
docker compose down -v
```

### Option B — Manual

```bash
# 1. Clone
git clone https://github.com/ismaellaya/SpearHead.git
cd SpearAI
cp .env.example .env

# 2. Python environment
python -m venv .venv
source .venv/bin/activate        # Linux / macOS
.venv\Scripts\activate           # Windows PowerShell
pip install -r requirements.txt

# 3. Neo4j (bolt://localhost:7687, web UI at http://localhost:7474)
docker-compose up -d

# 4. Backend (http://localhost:8000)
python -m uvicorn src.api:app --reload --host 0.0.0.0 --port 8000

# 5. Dashboard (http://localhost:3000)
cd dashboard && npm install && npm run dev
```

### Configuration

Copy `.env.example` to `.env` and fill in the values:

```env
# ── Neo4j (Docker Compose overrides NEO4J_URI automatically)
NEO4J_URI=bolt://localhost:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=changeme

# ── LLM Provider — pick one: local | gemini | claude | openai
LLM_PROVIDER=gemini

OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3

GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.0-flash

ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-sonnet-4-6

OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o

# ── Use case (set automatically via Setup Screen on first run)
# Values: academic | red_team | blue_team | awareness | threat_intel
# USE_CASE=

# ── Optional OSINT tools (can also be set at runtime from Settings)
GITHUB_TOKEN=           # Raises GitHub rate limit from 60 to 5 000 req/h
HUNTER_API_KEY=         # Hunter.io email finder (25 searches/month free)
APIFY_API_TOKEN=        # Apify social scraping — Instagram & TikTok profiles
APIFY_ENABLED=true      # Set to false to disable Apify without removing the key
HIBP_API_KEY=           # HIBP individual email lookup (paid key — $3.50/mo)
DECODO_API_KEY=         # Decodo Web Data API — Google SERP + full-page extracts ($5 free credit)
DECODO_ENABLED=true     # Set to false to go back to DuckDuckGo without removing the key
DECODO_GEO=             # Search country, e.g. Spain (empty = US)
DECODO_ENRICH_TOP_N=3   # Top public pages fetched in full (0 = off)
DECODO_ENRICH_MAX_CHARS=2000  # Max characters kept per page extract
```

> **Dashboard Settings** — API keys can also be updated at runtime from **Settings → OSINT Tools** (persisted to `.env`). Use the **Test** button to verify each key before running a scan.

---

## First Run

1. Open `http://localhost:3000`.
2. The **Setup Screen** will appear — select your use case (Academic, Red Team, Blue Team, Awareness, Threat Intel). This is saved automatically to `.env` and injects the appropriate authorization framing into every LLM prompt.
3. The main dashboard loads.

---

## Usage

1. Enter one or more targets in the sidebar textarea (person names, email addresses, or domains — up to 10 per run).
2. Add context hints in parentheses to disambiguate common names:
   ```
   John Smith (CTO at Acme Corp based in Madrid)
   alice.johnson@corp.com (IT Security engineer at Corp Ltd)
   ```
3. Optionally fill in the **Engagement Context** panel (org name, type, known domains, scope notes).
4. Choose a pipeline mode and the number of attack variation angles (1–3).
5. Click **Run Pipeline** and watch the Agent Console and knowledge graph update in real time.
6. Click **View Results** when complete to see generated emails with scores and critiques.

### Pipeline Modes

| Mode | Agents | Output |
|------|--------|--------|
| `full` | Scout → Profiler → Attack → Reviewer → Reporting | Emails + graph + report |
| `search` | Scout → Profiler | Graph only (no emails) |
| `deep_search` | Scout (extended depth) → Profiler | More OSINT + graph |

### Best Practices

**First run on a new target** — Enable Deep Search and add a disambiguation hint. Fill the Engagement Context with known domains to activate WHOIS/DNS/crt.sh passes and email pattern inference.

**Reducing false positives** — Use specific disambiguation hints (role + company + city), set `scope_notes` in Engagement Context, and use the confidence filter (HIGH) to review the reliable core first.

**Annotations** — Right-click any node → Annotate to mark nodes as `confirmed` (green), `false_positive` (red), or `needs_review` (amber). These persist in Neo4j and are respected by subsequent pipeline runs: false-positive nodes are never re-linked to the Person node and are excluded from AttackAgent RAG context.

**Before a new engagement** — Export the graph (FileDown → GEXF) for offline Gephi analysis, then use **Settings → Danger Zone → Clear Database** (requires confirmation) to start fresh.

### Resuming an Interrupted Run

Checkpoints are saved after each completed phase. Resume from the last checkpoint via:

```bash
POST /resume-pipeline/{run_id}
```

---

## API Reference (key endpoints)

| Method | Endpoint | Description | Rate limit |
|--------|----------|-------------|-----------|
| `GET` | `/health` | Service status (Neo4j, LLM, Pro features) | — |
| `GET` | `/setup-status` | First-run setup state + available use cases | — |
| `POST` | `/setup` | Save selected use case to `.env` | — |
| `POST` | `/run-pipeline` | Start pipeline (supports batch targets) | 5/min |
| `POST` | `/resume-pipeline/{run_id}` | Resume from checkpoint | 5/min |
| `POST` | `/cancel-pipeline` | Request cancellation of the running pipeline | — |
| `GET` | `/pipeline-status` | Current phase + log snapshot | — |
| `WS` | `/ws/logs` | Real-time logs, status, and batch progress | — |
| `GET/POST` | `/graph-data` | Full graph (nodes + edges) | — |
| `POST` | `/run-query` | Execute Cypher query (max 2000 chars) | 20/min |
| `GET` | `/analytics` | Graph metrics: centrality, density, components | — |
| `POST` | `/analyze-email` | Standalone phishing detection | 10/min |
| `POST` | `/generate-email/{node_id}` | Generate email from a graph node | — |
| `POST` | `/nodes/{node_id}/annotate` | Annotate a node | — |
| `PUT` | `/nodes/{node_id}` | Update node properties | — |
| `DELETE` | `/nodes/{node_id}` | Delete node and all relationships | — |
| `POST` | `/nodes` | Create (MERGE) a new node | — |
| `GET` | `/export-graph` | Export as CSV zip or GEXF (`?format=csv\|gexf`) | — |
| `GET` | `/history` | List saved pipeline results | — |
| `GET` | `/config/tools` | Which optional API keys are configured | — |
| `POST` | `/config/tools` | Update OSINT API keys at runtime | — |
| `POST` | `/config/tools/test` | Validate configured keys (GitHub, Hunter.io, HIBP, Decodo) | — |

Interactive docs available at `http://localhost:8000/docs` (Swagger UI).

**Example — start a pipeline:**

```bash
curl -X POST http://localhost:8000/run-pipeline \
  -H "Content-Type: application/json" \
  -d '{
    "targets": ["Alice Smith (Marketing at Acme Corp)"],
    "mode": "full",
    "variations_count": 2,
    "detection_method": "entropy",
    "org_context": {
      "org_name": "Acme Corp",
      "org_type": "corporation",
      "known_domains": ["acme.com"],
      "scope_notes": "Authorized red team — signed SoW ref #2024-RT-001"
    }
  }'
```

---

## SpearDetector

Standalone module for analyzing suspicious emails without running the full pipeline.

```bash
POST /analyze-email
Content-Type: application/json

{"content": "<email text>", "method": "entropy"}   # method: entropy | ai
```

| Method | How it works | API key needed |
|--------|-------------|----------------|
| `entropy` | Shannon entropy, multilingual keyword matching, link inspection, URL redirect chains | No |
| `ai` | LLM-based semantic phishing pattern detection | Yes (configured LLM) |

Rate limit: 10 analyses per minute.

---

## Pro Features

The **SpearHead Pro** package (`spearhead-pro`) adds:

- **HTML Report Generation** — full styled report per pipeline run: cover page, resource usage (tokens + USD cost per phase), reconnaissance summary, entity graph stats, all generated emails with scores and critiques, and mitigations.
- **PDF Export** — Playwright/Chromium-based A4 PDF rendering; accessible from the History panel.

The Free tier includes all agents, the dashboard, the knowledge graph, the SpearDetector, CSV/GEXF export, JSON results, run history, and all OSINT tools.

```bash
# After purchasing, install the .whl file
pip install spearhead_pro-1.0.0-py3-none-any.whl

# Verify — /health will show reports_available: true
python -c "from spearhead_pro import ReportingAgent; print('Pro installed')"
```

---

## Troubleshooting

**Neo4j not connecting** — Run `docker-compose up -d` and verify the web UI at `http://localhost:7474` (credentials: `neo4j` / `changeme`). The pipeline continues without Neo4j but results won't be persisted.

**LLM not responding** — For Ollama: verify the model is pulled (`ollama pull llama3`). For cloud providers: check your API key in `.env` or Settings → LLM Config. The LLM retries up to 3 times (1s / 5s / 15s).

**DuckDuckGo returns no results** — DuckDuckGo rate-limits aggressive queries. Wait 30–60 seconds between runs. Try simplifying the target name or disabling Deep Search. Setting `DECODO_API_KEY` avoids this by searching Google through Decodo.

**Decodo search falls back to DuckDuckGo** — Check the backend log: `Decodo rejected the API key` means the key is wrong (use **Test** in Settings). `Page extracts: 0/3` is normal when the top results are login-walled sites (LinkedIn, Instagram…) or PDFs, which are skipped by design.

**Windows encoding errors (cp1252)** — Run `chcp 65001` in cmd/PowerShell, or set `PYTHONUTF8=1` in your environment. All source files include `# -*- coding: utf-8 -*-`.

**Apify returns nothing** — Verify `APIFY_API_TOKEN` is set and Apify is enabled in Settings → OSINT Tools. Results depend on the target profile's visibility settings on Instagram/TikTok.

---

## Contributing

Contributions are welcome. Please maintain the **defensive research** focus.

1. Fork the repository
2. `git checkout -b feature/your-feature`
3. `git commit -m 'Add your feature'`
4. `git push origin feature/your-feature`
5. Open a Pull Request

- [Discussions](https://github.com/ismaellaya/SpearHead/discussions)
- [Issues](https://github.com/ismaellaya/SpearHead/issues)

---

## License

Distributed under the [MIT License](LICENSE). © Ismael Laya
