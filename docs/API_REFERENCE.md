# API Reference

Every endpoint of the backend on `develop` (`098201c`, 29 Dec 2026, after PR #150), checked against the live
OpenAPI schema on 27 Dec and against the code for the changes since (PRs #146-#150). Base path: `/api/v1`. Interactive documentation with full schemas: `http://localhost:8000/docs`
(Swagger) or `/redoc` (the port is `BACKEND_PORT`, 8000 by default).

**Auth column:** *public* = no token · *user* = `Authorization: Bearer <access token>` · *admin* = user
with role `admin`. Rules that apply everywhere:

- Another user's private resource returns **404** (never 403), so its existence is not revealed. This
  applies to users; what admins can read is listed in [PRIVACY_AND_ACCESS.md](PRIVACY_AND_ACCESS.md).
- Responses never contain chunk ownership metadata (`user_id`) or raw exception text.
- A quarantined or wiped account cannot change data (403).
- Rate-limited endpoints return **429** with a `Retry-After` header.

## Health

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/` | public | Service name, environment, links to `/docs` and `/api/health` |
| GET | `/api/health` | public | Status of Ollama (with its models), PostgreSQL, Redis and ChromaDB |

## Authentication — `api/v1/auth.py`

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/auth/firebase` | public | `{id_token}` from Firebase Google sign-in → access + refresh JWT. Creates the account on first sign-in (role `user`) |
| POST | `/auth/refresh` | public, body `{refresh_token}` | Returns a new token pair; blacklisted refresh tokens, and refresh tokens issued before a sign-out of all devices, are refused |
| POST | `/auth/logout` | user, optional body `{refresh_token}` | Blacklists the access (and refresh) token in Redis; fails closed with 503 if Redis is down |
| POST | `/auth/logout-all` | user, no body | FR-118: signs the caller out of every device, this one included. Stores a per-user cutoff time in Redis; every access and refresh token issued at or before it gets 401. Audit event `auth_signed_out_everywhere`; fails closed with 503 if Redis is down |

## Users — `api/v1/users.py`

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/users` | admin | List users |
| GET | `/users/me` | user | The signed-in user |
| DELETE | `/users/me` | user | Delete own account (soft delete, private collection purged) |
| DELETE | `/users/me/private-collection` | user | Delete own private vector collection |
| DELETE | `/users/{user_id}` | user (self) or admin | Delete an account; 409 if quarantined |
| PATCH | `/users/{user_id}/role` | admin | Change a user's role |

## Documents — `api/v1/documents.py`

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/documents/upload-check` | user | Check a planned batch (names, sizes) against the batch cap and storage before sending files; never refused for the rate limit (the client waits on 429, AL-459) |
| POST | `/documents` | user | Upload (multipart: `file`, `visibility` = private/public, optional `collection_id`). 201, status `queued`; 400 bad type, 409 duplicate, 413 / 429 over limits |
| GET | `/documents` | user | Own documents and public documents |
| GET | `/documents/{id}` | user | One document (`user_id` shown only to the owner) |
| PUT | `/documents/{id}` | user (owner) | Replace the file and/or change its collection; 202, re-indexed in the background |
| POST | `/documents/{id}/retry` | user (owner) | Re-queue a failed document; 202 |
| POST | `/documents/{id}/publish` | user (owner) | Publish an indexed private document as a new public document; 201 |
| GET | `/documents/{id}/content` | user | Inline view. The owner gets the file (a PPTX as its PDF slide preview; 409 until it is ready); any other signed-in user gets only the safe preview copy of an indexed public document (PDF, PNG, JPG or text; DOCX and PPTX as a PDF), audit-logged as `public_document_viewed`; anything else is 404 |
| GET | `/documents/{id}/download` | user (owner) | Original file; other users get 404 and an audit entry `download_blocked` |
| DELETE | `/documents/{id}` | user (owner; admin for public) | Delete the document, its chunks, vectors, images and files; 204 |

Supported types: `.pdf`, `.docx`, `.pptx`, `.txt`, `.png`, `.jpg`, `.jpeg`; at most 1 GB per file and 1,000 files
per selection; uploads are rate-limited to 60 files per minute per user, and the upload list waits on 429 and continues (AL-459). Statuses: `queued`, `scanning`, `processing`, `indexed`, `failed`, `rejected` (and the older
`pending`). See [ARCHITECTURE.md](ARCHITECTURE.md) §4.

## Collections — `api/v1/collections.py`

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/collections` | user | Own collections |
| POST | `/collections` | user | Create (`{name}`, unique per user); 201 |
| GET | `/collections/{id}` | user (owner) | One collection |
| PUT | `/collections/{id}` | user (owner) | Rename |
| DELETE | `/collections/{id}` | user (owner) | Delete; its documents become "Uncategorized" and conversations locked to it become unscoped; 204 |

## Search — `api/v1/retrieval.py`, `keyword_search.py`, `live_search.py`

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/retrieval/query` | user | `query`, `mode` (`semantic` / `keyword` / `hybrid`), `top_k` (≤ 50), filters, `min_relevance`, `rerank`, `include_public` / `include_private`. Filter `file_types` takes `pdf`, `docx`, `pptx`, `txt`. Returns authorised chunks, `no_relevant_results`, `reranked` |
| POST | `/retrieval/keyword` | user | BM25 keyword search; optional `collection_ids` / `document_ids` (1-100 each) narrow it, an unknown or foreign collection is 404 |
| POST | `/retrieval/live` | user | Search-as-you-type: keyword under 3 characters, hybrid from 3; per-user rate limits; optional `collection_ids` / `document_ids` like keyword search (an empty scope returns no results) |

Details: [RETRIEVAL_AUTHORIZATION.md](RETRIEVAL_AUTHORIZATION.md), [RELEVANCE_THRESHOLD.md](RELEVANCE_THRESHOLD.md),
[RERANKING.md](RERANKING.md).

## Chat — `api/v1/chat.py`

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/chat/ask` | user | Ask a question; JSON or `text/event-stream`; 30 per minute. Optional `collection_ids` / `document_ids` scope; a conversation started with one collection is locked to it (409 on a switch) |
| GET | `/chat/conversations` | user | Own conversations, with `collection_id` / `collection_name` |
| GET | `/chat/conversations/{id}` | user (owner) | One conversation with messages and sources |
| DELETE | `/chat/conversations/{id}` | user (owner) | Delete; 204 |

Request, response, streaming events and errors: [API_CHAT.md](API_CHAT.md).

## Speech — `api/v1/speech.py`

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/speech/transcribe` | user | Audio file (≤ 10 MB) → text, via faster-whisper in the `whisper-voice` service. Used by Dictate and Live voice. 503 when off or unavailable, 504 on timeout |
| POST | `/speech/synthesize` | user | `{text, voice?, speed?}` (≤ 600 characters) → `audio/wav`, via Kokoro in `whisper-voice`. Used by Live voice and Listen; 120 per minute per user (fails open if Redis is down); 413 too long, 503 off or unavailable, 504 timeout |

Audio is processed in memory and never stored.

## Public (guests) — `api/v1/public.py`

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/public/documents` | public | Names of the showcase documents |
| GET | `/public/limits` | public | The visitor's remaining free questions |
| POST | `/public/ask` | public | Question over showcase documents only; excerpts ≤ 400 characters; 3 per minute and 5 per day per browser, 30 per minute and 150 per day per IP |

## Admin — `api/v1/admin.py`

All require role `admin` (403 otherwise).

| Method | Path | Description |
|---|---|---|
| GET | `/admin/users` | List users |
| GET | `/admin/users/health` | Email, name, status, document count, storage used and storage limit, last activity per user (`limit` ≤ 200, `offset`). See [USER_HEALTH.md](USER_HEALTH.md) |
| PATCH | `/admin/users/{user_id}/role` | Change a role |
| POST | `/admin/users/{user_id}/wipe` | `{"confirm": true}` → delete all of a user's data; returns a summary. A security quarantine stays in place |
| POST | `/admin/users/{user_id}/unquarantine` | Lift a quarantine |
| PUT | `/admin/users/{user_id}/storage-limit` | `{"storage_limit_bytes": n}` (1 MB – 1 TB) sets one user's storage limit; `null` returns to the default (`MAX_USER_STORAGE_BYTES`). Nothing is deleted when the limit is below current use; uploads stop until the user is under it. Audit-logged |
| GET | `/admin/roles` | Available roles |
| GET | `/admin/audit-log` | Security audit log, paged and filterable (event type, user, dates, text); includes the decrypted IP address |
| PATCH | `/admin/documents/{document_id}/showcase` | `{"showcase": true/false}` on a public, indexed document |

## Admin System Settings — `api/v1/admin_settings.py`

All require role `admin`. Changes apply at once to chat, `/retrieval/query` (when the request names no
mode) and live search, and are audit-logged.

| Method | Path | Description |
|---|---|---|
| GET | `/admin/settings/search` | Active search settings: `search_mode` (`hybrid` / `semantic` / `keyword`), `min_similarity`, `min_keyword_relevance`, `default_top_k`, `max_top_k`, embedding model, `is_default`, who changed them and when |
| PUT | `/admin/settings/search` | Change any of them; stored in `UPLOAD_DIR/system_settings.json` (or `SYSTEM_SETTINGS_PATH`) |
| POST | `/admin/settings/search/reset` | Back to the defaults from `.env` |

## Admin ChromaDB — `api/v1/admin_chroma.py`

All require role `admin`. The console reads ChromaDB directly, so it shows chunk text of **every**
collection, including other users' private ones, with the owner's email and name. Deletes and exports are
audit-logged.

| Method | Path | Description |
|---|---|---|
| GET | `/admin/chromadb/status` | Connection status, collection and vector counts, configuration |
| POST | `/admin/chromadb/reconnect` | Reconnect the ChromaDB client |
| GET | `/admin/chromadb/collections` | Collections classified as public, private or unknown |
| GET | `/admin/chromadb/collections/{collection_name}` | Collection details with unredacted sample chunks (`sample_limit` ≤ 50) |
| DELETE | `/admin/chromadb/collections/{collection_name}` | Delete a collection |
| GET | `/admin/chromadb/documents` | Documents aggregated across public and private collections with owner attribution (filters, paging, `public_total` / `private_total`) |
| GET | `/admin/chromadb/documents/{collection_name}/{document_id}` | Every chunk of one document, full unredacted text and metadata, private documents included |
| POST | `/admin/chromadb/documents/bulk-delete` | Delete the vectors of selected documents |
| POST | `/admin/chromadb/documents/bulk-download` | Export selected documents (≤ 500): chunks and metadata as `json`, `jsonl`, `csv`, `markdown` or `xml`, private documents included; or `original` files, which is refused (403) for another user's private document |
| GET | `/admin/chromadb/integrity` | ChromaDB-side integrity report |

## Internal services (not exposed to browsers)

| Service | Endpoint | Used by |
|---|---|---|
| `whisper` :9000 | `GET /health`, `POST /ocr`, `GET /ocr/engines` | Worker (OCR) |
| `whisper-voice` :9000 (host 9001) | `GET /health`, `POST /transcribe`, `POST /synthesize` | Backend (speech) |
| `ollama` :11434 | `POST /api/embed` | Backend and worker (embeddings) |
| `clamav` :3310 | clamd protocol | Worker (malware scan) |
