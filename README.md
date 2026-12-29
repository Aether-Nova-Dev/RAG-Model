# Aether Link — Secure Document Intelligence & Context-Aware RAG

> **Team:** Aether Link (Jira project `AL`) · **Branch documented:** `develop` (`098201c`, 29 Dec 2026, after PR #150)
> **Repository:** `Aether-Nova-Dev/RAG-Model`

Aether Link lets each user upload their own documents and ask questions about them, by typing or by
voice. Answers cite the exact passages they come from, and no user can see another user's private
documents. Files are virus-scanned and parsed in an isolated sandbox, text inside images (including
normal handwriting) is read with OCR, and access is enforced by PostgreSQL row-level security as well
as by the API.

> **Admins are not users.** Administrators can read the text of every indexed document, private ones
> included, in the ChromaDB console. They cannot download other users' private original files or read
> their conversations. Details: [docs/PRIVACY_AND_ACCESS.md](docs/PRIVACY_AND_ACCESS.md).

![System map: every part and its limit](docs/presentation/slide-02.png)

---

## What it does

| Area | Features |
|---|---|
| **Accounts** | Google Sign-In (Firebase) exchanged for our own JWT session; roles `user` / `admin`; guests on the landing page |
| **Documents** | Upload PDF, DOCX, PPTX, TXT, PNG, JPG (≤ 1 GB each, up to 1,000 per selection, sent in a queue at 60 files per minute); private or public; collections; re-index, retry, publish, delete; safe in-browser viewer; owner-only download |
| **Processing** | Staged upload → ClamAV scan → sandboxed parsing → OCR of images (printed and handwritten) → near-duplicate check → 400-token chunks → embeddings → ChromaDB + PostgreSQL |
| **Search** | Semantic, keyword (BM25) and hybrid search with filters, relevance threshold, optional re-ranking, search-as-you-type |
| **Chat** | Streamed answers with `[n]` citations, highlighted evidence, follow-ups with conversation memory, `@file` targeting, document comparisons; a chat can be scoped to one collection or chosen files and stays locked to its collection |
| **Voice** | Dictate a question, talk to the assistant in a Live voice conversation (spoken answers, interruptions), or Listen to any answer |
| **LMS extension** | AetherLink Assistant for Chrome, Edge and Firefox: sync Moodle course files into your collections, ask about them with chat history, Dictate and Live voice; uses the login of the open web app |
| **Admin** | User health, quarantine, data wipe, roles, storage limits, showcase documents for guests, security audit log, ChromaDB console, System Settings (search mode and thresholds) |
| **Security** | RLS on 12 tables, per-user vector collections, parser sandbox, prompt-injection cleaning, rate limits, encrypted audit IPs, HTTPS only |

---

## Architecture at a glance

| Component | Technology | Port (localhost) | Purpose |
|---|---|---|---|
| Web entry | Caddy 2.8 | 443 / 80 | HTTPS (TLS 1.3), the only public entry |
| Frontend | React 19, TypeScript, Vite 8, Tailwind 4, nginx | via Caddy | Single-page app |
| Backend API | FastAPI, Python 3.11 | 8000 (`BACKEND_PORT`) | REST API under `/api/v1`, OpenAPI at `/docs` |
| Worker | Celery | – | Background document processing |
| Database | PostgreSQL 17 | 5432 | Relational data with row-level security |
| Queue / cache | Redis 7 | 6379 | Celery broker, token blacklist, rate limits |
| Vector DB | ChromaDB | 8001 | Private collection per user + public collection |
| Embeddings | Ollama `nomic-embed-text` (768 dims) | 11434 (`OLLAMA_PORT`) | Chunk and question vectors |
| OCR | `whisper` service: Tesseract + RapidOCR PP-OCRv6 (handwriting route) | 9000 | Text in images |
| Speech | `whisper-voice` service: faster-whisper (speech-to-text) + Kokoro (text-to-speech) | 9001 | Dictation, Live voice, Listen |
| Antivirus | ClamAV 1.4 | 3310 | Scan every upload |
| Parser sandbox | `rag-parser-sandbox` (Docker) | – | Isolated parsing, no network |
| Answer models | Groq `qwen/qwen3.8-27b` → `openai/gpt-oss-120b` → Alibaba `qwen-plus` | – | Intent routing and grounded answers (hosted) |
| Identity | Firebase Authentication (Google) | – | Sign-in |

Documents, files and vectors stay on our server. The question, recent turns and the authorised passages
are sent to the hosted answer model. Every port is bound to `127.0.0.1`; if one is taken on your machine,
change it in `.env` (for example `BACKEND_PORT=8010`, `OLLAMA_PORT=11435`).

Full detail: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

---

## Quickstart (Docker, recommended)

Prerequisites: Docker Desktop, Git, and a Groq API key (and optionally an Alibaba Model Studio key).

```bash
# 1. Configuration
cp .env.example .env
#    Set at least: SECRET_KEY, GROQ_API_KEY, FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL /
#    FIREBASE_PRIVATE_KEY, and the public VITE_FIREBASE_* values. See docs/CONFIGURATION.md.
#    The frontend image reads VITE_FIREBASE_* from this root .env at build time
#    (not from frontend/.env.local): rebuild the frontend after changing them.

# 2. Parser sandbox image (once, and after changes to docker/parser)
docker build -t rag-parser-sandbox:latest docker/parser

# 3. Whole stack (migrations run automatically when the backend starts)
docker compose up -d --build
docker compose ps
```

| Open | What |
|---|---|
| https://localhost | The app. Trust Caddy's local certificate once: `docker compose exec caddy caddy trust`, or accept the browser warning |
| http://localhost:8000/docs | API documentation (Swagger); use your `BACKEND_PORT` if you changed it |
| http://localhost:8000/api/health | Health check of the services |

The `ollama` container pulls `nomic-embed-text` on its first start. In the Firebase console, add every
domain users sign in from (`localhost` or a production domain) under **Authentication → Settings →
Authorized domains**.

### First admin

Every new Google account gets `role = 'user'`. Sign in once, then promote the first administrator as the
database owner:

```sql
UPDATE users SET role = 'admin'
WHERE email = 'admin@example.com' AND firebase_uid IS NOT NULL AND is_deleted = FALSE AND status = 'active';
```

The `trg_users_sync_user_roles` trigger updates `user_roles`; sign out and in again to get an admin token.

---

## Local development (hot reload)

Python environment: conda env **`rag-model`** (Python 3.11). Add new dependencies to
`backend/requirements.txt`.

```bash
conda create -n rag-model python=3.11 -y
conda run -n rag-model pip install -r backend/requirements.txt

docker compose up -d postgres redis chromadb clamav ollama whisper whisper-voice   # infrastructure only
docker compose stop backend worker frontend                           # if the full stack is running

conda run -n rag-model alembic -c backend/alembic.ini upgrade head
conda run -n rag-model uvicorn backend.app.main:app --reload --port 8000
conda run -n rag-model celery -A backend.app.core.celery_app:celery_app worker --loglevel=info

cd frontend && npm install && npm run dev                             # http://localhost:3000, proxies /api to :8000
```

The parser sandbox receives files on stdin (`PARSER_INPUT_MODE=stdin`, the default). More: [frontend/FRONTEND_STRUCTURE.md](frontend/FRONTEND_STRUCTURE.md).

---

## Tests

```bash
cd backend && conda run -n rag-model python -m pytest tests -q          # about 1,340 test cases
cd backend && conda run -n rag-model python -m pytest tests -m isolation # security isolation suite
cd frontend && npm test                                                  # Vitest, 362 tests
conda run -n rag-model python -m backend.evaluation.run                  # RAG evaluation -> docs/EVALUATION.md
```

Backend tests need PostgreSQL at `DATABASE_URL` migrated to head; Chroma and Ollama are faked. Use a
separate test database: never run the tests inside `rag_backend` or against the database the stack uses
(`POSTGRES_DB`, `rag_db` by default). On Windows, run Vitest from a path that starts with an upper-case `C:\`.
CI (`.github/workflows/backend-tests.yml`) runs the isolation suite and the full suite on every push and
pull request to `develop` and `main`.

---

## Database

PostgreSQL 17, 13 tables (plus `alembic_version`), Alembic head **`a6c2e9f4b8d1`**. The app connects as the non-superuser
`rag_app` role; migrations run as `postgres`.

![ERD](docs/erd/01_ERD_database.png)

```bash
conda run -n rag-model alembic -c backend/alembic.ini current
conda run -n rag-model alembic -c backend/alembic.ini upgrade head
conda run -n rag-model alembic -c backend/alembic.ini revision --autogenerate -m "describe_change"
```

Every new table needs `GRANT`s to `rag_app` and RLS policies in its migration
([docs/ARCHITECTURE.md §9.4](docs/ARCHITECTURE.md)). Schema, constraints, functions and the full
migration chain: **[docs/ERD.md](docs/ERD.md)**.

---

## Project structure

```text
RAG-Model/
├── docker-compose.yml          # the whole stack
├── .env.example                # every setting, documented in docs/CONFIGURATION.md
├── aetherlink-assistant-extension/   # browser extension: Moodle sync, Ask AI, voice (PR #148)
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── alembic.ini, alembic/versions/       # 27 migrations
│   ├── app/
│   │   ├── main.py                          # FastAPI app, /api/health
│   │   ├── api/deps.py                      # CurrentUser, AdminUser, DbSession (JWT + RLS binding)
│   │   ├── api/v1/                          # auth, users, admin, admin_chroma, admin_settings, documents,
│   │   │                                    # collections, retrieval, keyword_search, live_search, chat, public, speech
│   │   ├── core/                            # config, security (JWT), crypto, roles, redis, celery_app
│   │   ├── db/                              # session, rls, rls_policies, chroma, locks
│   │   ├── models/                          # 13 tables
│   │   ├── schemas/                         # Pydantic request/response models
│   │   ├── services/                        # ingestion, OCR, search, QA, LLM, admin, speech (51 modules)
│   │   ├── tasks/document_tasks.py          # Celery processing job
│   │   └── scripts/                         # integrity_check, download_models
│   ├── evaluation/                          # RAG evaluation harness
│   └── tests/                               # pytest suite (fixtures in conftest.py)
├── docker/
│   ├── caddy/Caddyfile                      # HTTPS entry
│   ├── parser/                              # sandbox image (runner.py)
│   ├── whisper/                             # OCR service (adaptive pipeline, handwriting route)
│   ├── whisper-voice/                       # speech-to-text + text-to-speech service
│   └── ollama/                              # embeddings container
├── frontend/                                # React app (pages, components, services, hooks)
└── docs/                                    # documentation (index: docs/README.md)
```

---

## Documentation

| Document | Contents |
|---|---|
| [docs/README.md](docs/README.md) | Index of all documentation |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, flows, voice, frontend, storage, RLS, testing, requirements map |
| [docs/PRIVACY_AND_ACCESS.md](docs/PRIVACY_AND_ACCESS.md) | Who can see what (users, admins, operators) |
| [docs/AI_PIPELINE.md](docs/AI_PIPELINE.md) | Models, ingestion and answering pipeline, evaluation |
| [docs/ERD.md](docs/ERD.md) | Database schema, constraints, functions, migration chain |
| [docs/DFD.md](docs/DFD.md) | Data flow diagrams, level 0 to 2 (processing, answering, live voice) |
| [docs/API_REFERENCE.md](docs/API_REFERENCE.md) | Every endpoint |
| [docs/API_CHAT.md](docs/API_CHAT.md) | Chat and guest Q&A contract |
| [docs/CONFIGURATION.md](docs/CONFIGURATION.md) | Every environment variable |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | Every merged pull request, by sprint |
| [docs/presentation/](docs/presentation/README.md) | Presentation slides (1920×1080) |

---

## Team workflow

- Branch from **`develop`**, open pull requests into **`develop`**; the lead (Muhammad Ayyan) reviews,
  tests and merges `develop` → `main`.
- Branch names: `feature/fr-XXX-short-name`. Commits: Conventional Commits (`feat(scope): …`, `fix(scope): …`).
- Never commit `.env`, uploaded files, `uploads/` or `chroma_data/`.
- Check-in format and rules: [.agents/rules/team-workflow.md](.agents/rules/team-workflow.md);
  PR checklist: [.github/pull_request_template.md](.github/pull_request_template.md).

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `ModuleNotFoundError: No module named 'backend'` | Run commands from the repository root |
| `Config file 'alembic.ini' not found` | Use `alembic -c backend/alembic.ini …` from the root |
| `permission denied for table …` | The table's migration is missing `GRANT` / RLS for `rag_app` (ARCHITECTURE §9.4) |
| Uploads stay `queued` | The worker is not running: `docker compose logs -f worker` |
| Documents fail with a sandbox error | Build the image: `docker build -t rag-parser-sandbox:latest docker/parser` |
| Google sign-in popup fails | Add the domain under Firebase → Authorized domains; rebuild the frontend after changing `VITE_FIREBASE_*` |
| "The answer service is unavailable" | Check `GROQ_API_KEY` / `ALIBABA_API_KEY` and `LLM_PROVIDERS` in `.env` |
| Port 5432, 8000 or 11434 already in use | Set `POSTGRES_PORT` / `BACKEND_PORT` / `OLLAMA_PORT` in `.env` (11434 is often the desktop Ollama app) |
| Login says "Firebase authentication is not configured" | Put the `VITE_FIREBASE_*` values in the root `.env` and rebuild the frontend |
