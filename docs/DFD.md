# Data Flow Diagrams (DFD)

How data moves through Aether Link, from the outside world down to the internal processes and data
stores. Based on the code in `backend/app/` and `frontend/src/` on `develop` (`098201c`, 29 Dec 2026, after PR #150).

Answers come from **hosted LLM APIs** (Groq, then Alibaba), drawn as an external entity. Embeddings
(Ollama), OCR (`whisper`) and speech (`whisper-voice`) run in our own containers and are drawn inside
the system.

Rendered images: `dfd/02` … `dfd/06` (`.png`), sources next to them (`.mmd`); re-render with
`python -I docs/tools/render_docs.py diagrams`. The Mermaid blocks below are identical to the `.mmd`
files.

## Level 0: context diagram

```mermaid
flowchart LR
    U([Registered user])
    A([Administrator])
    G([Guest visitor])
    L[[Hosted LLM APIs<br/>Groq, Alibaba]]
    F[[Firebase Auth<br/>Google Sign-In]]
    S((0<br/>Aether Link<br/>system))

    U -- "Google sign-in, documents, questions, voice" --> S
    S -- "answers with cited sources, spoken replies, document status, previews" --> U
    A -- "user actions, showcase choices, search settings, vector store actions" --> S
    S -- "user health, audit log with IPs, full chunk text of every document incl. private, exports" --> A
    G -- "questions about showcase documents" --> S
    S -- "answers with highlighted excerpts, free-question count" --> G
    S -- "question, recent turns, authorised passages" --> L
    L -- "intent decision, generated answer" --> S
    S -- "Firebase ID token" --> F
    F -- "verified Google identity (UID, email)" --> S
```

Everything else (PostgreSQL, ChromaDB, Redis, file storage, ClamAV, Ollama embeddings, whisper OCR,
whisper-voice speech, the parser sandbox) runs inside the system boundary on our own host.

The flow from the system to the **Administrator** includes the full text of every document's chunks,
private ones included, through the ChromaDB console. Administrators cannot download other users'
private original files or read their conversations. See [PRIVACY_AND_ACCESS.md](PRIVACY_AND_ACCESS.md).

## Level 1: main processes and data stores

```mermaid
flowchart TB
    U([User])
    A([Admin])
    G([Guest])
    L[[Hosted LLM APIs]]
    F[[Firebase Auth]]

    P1((1<br/>Authenticate<br/>and manage account))
    P2((2<br/>Upload and<br/>stage document))
    P3((3<br/>Scan, process<br/>and index))
    P4((4<br/>Search and<br/>answer questions))
    P5((5<br/>Public guest<br/>Q&amp;A))
    P6((6<br/>Administration<br/>and audit))
    P7((7<br/>Voice: dictation,<br/>live voice, Listen))

    D1[(D1 PostgreSQL<br/>users, documents, chunks, images,<br/>conversations, citations, audit log)]
    D2[(D2 ChromaDB<br/>private and public vectors)]
    D3[(D3 File storage<br/>staging, originals, previews,<br/>images, quarantine, search settings)]
    D4[(D4 Redis<br/>job queue, token blacklist,<br/>rate limits, guest counters)]

    U -- "Firebase ID token" --> P1
    P1 -- "access + refresh JWT" --> U
    P1 <-- "verify token (Google)" --> F
    P1 <-- "user record" --> D1
    P1 <-- "blacklisted tokens" --> D4

    U -- "files + visibility + collection (queued, waits on 429)" --> P2
    P2 -- "staged file" --> D3
    P2 -- "document row (queued)" --> D1
    P2 <-- "processing job, upload rate counters" --> D4
    P2 -- "accepted / rejected / wait N s" --> U

    D4 -- "next job" --> P3
    D3 -- "staged file" --> P3
    P3 -- "chunks, images, fingerprints, status" --> D1
    P3 -- "vectors" --> D2
    P3 -- "promoted file, preview copy, quarantined file" --> D3

    U -- "question" --> P4
    D1 -- "history, ownership check (RLS), keyword index" --> P4
    D2 -- "candidate passages" --> P4
    D3 -- "active search settings" --> P4
    P4 -- "question, turns, passages" --> L
    L -- "intent, answer" --> P4
    P4 -- "saved turn + citations" --> D1
    P4 -- "answer + citations" --> U

    G -- "question" --> P5
    D4 <-- "free-question counters" --> P5
    D2 -- "showcase passages" --> P5
    P5 -- "question, passages" --> L
    P5 -- "answer + excerpts" --> G

    U -- "audio" --> P7
    P7 -- "transcribed question" --> P4
    P4 -- "answer text" --> P7
    P7 -- "transcript, spoken reply" --> U

    A -- "wipe, quarantine, showcase, roles, storage limits, search settings" --> P6
    D1 <-- "user health, audit events" --> P6
    D2 <-- "all collections incl. private chunk text, delete, export" --> P6
    P6 -- "delete user files, save search settings" --> D3
    P6 -- "reports, chunk text, exports" --> A
```

| Process | What it does | Main code |
|---|---|---|
| 1 Authenticate | Firebase Google Sign-In (`POST /auth/firebase`), internal JWTs, refresh rotation, logout blacklist, roles, account deletion | `api/v1/auth.py`, `services/firebase_auth.py`, `services/auth_state.py`, `api/v1/users.py` |
| 2 Upload and stage | Batch pre-check (1,000 files, storage), rate limits (60 files per minute, 2 GB per hour; the browser queue waits on 429), type and magic-byte check, double-extension check, SHA-256 duplicate check, staging file, queue job | `api/v1/documents.py`, `services/upload_limits.py`, `services/storage_paths.py`, `frontend/src/hooks/useUploadQueue.ts` |
| 3 Scan, process, index | ClamAV scan, sandboxed parsing, OCR in whisper, near-duplicate check, cleaning, token chunking, enrichment, embedding, preview copy, promotion | `tasks/document_tasks.py`, `services/document_ingest.py` |
| 4 Search and answer | Intent routing, keyword / semantic / hybrid search (mode from System Settings), RLS re-check, relevance cut, grounded answer via hosted LLM, citations, history; live search | `api/v1/retrieval.py`, `api/v1/live_search.py`, `api/v1/chat.py`, `services/qa.py`, `services/system_settings.py` |
| 5 Public guest Q&A | Answers over admin-selected showcase documents, per-browser and per-IP limits | `api/v1/public.py` |
| 6 Administration | User health, quarantine, wipe, roles, storage limits, showcase, audit log, ChromaDB console (reads and exports chunk text of every collection), System Settings | `api/v1/admin.py`, `api/v1/admin_chroma.py`, `api/v1/admin_settings.py` |
| 7 Voice | Dictation: audio → text in the question box. Live voice: audio → question → process 4 → answer → spoken reply. Listen: answer → spoken reply | `api/v1/speech.py`, `services/speech.py`, `frontend/src/hooks/useLiveVoice.ts`, `useReadAloud.ts` |

## Level 2: process 3, document processing (background worker)

```mermaid
flowchart LR
    Q[(D4 Redis job)] --> W0[3.0 Claim processing slot<br/>max 2 per user]
    W0 --> W1[3.1 ClamAV scan<br/>of staged file]
    W1 -- "infected" --> RJ[(D1 rejected<br/>D3 quarantine)]
    W1 --> W2[3.2 Parse in sandbox<br/>no network, read-only]
    W2 --> W3[3.3 OCR images<br/>whisper: Tesseract + RapidOCR]
    W3 --> W4[3.4 Near-duplicate check<br/>MinHash 50% or more]
    W4 --> W5[3.5 Clean and split<br/>400 tokens / 80 overlap]
    W5 --> W6[3.6 Enrich<br/>document, page, section, summary]
    W6 --> W7[3.7 Embed<br/>nomic-embed-text, Ollama container]
    W7 --> V[(D2 ChromaDB)]
    W6 --> P[(D1 document_chunks)]
    W7 --> W8[3.8 Safe preview copy<br/>in sandbox]
    W8 --> W9[3.9 Promote file<br/>status: indexed]
    W9 --> S[(D1 / D3)]
    W2 -. "fails / timeout / OOM" .-> F[(D1 status: failed<br/>+ reason, Retry button)]
```

## Level 2: process 4, answering a question

```mermaid
flowchart LR
    Qn([Question]) --> A0[4.0 Rate limit, load history,<br/>resolve scope: collection, files]
    A0 --> A1[4.1 Intent router<br/>hosted LLM]
    A1 -- "chat / general / refusal" --> Dir([Direct reply, no documents])
    A1 -- "document question" --> A2[4.2 Search in the active mode<br/>hybrid by default<br/>own private + public,<br/>only inside the scope]
    A2 --> A3[4.3 Re-check every passage<br/>against PostgreSQL RLS]
    A3 --> A4[4.4 Relevance cut-off<br/>enough evidence?]
    A4 -- "no" --> N([Not enough information])
    A4 -- "yes" --> A5[4.5 Remove injected instructions,<br/>fit context window]
    A5 --> A6[4.6 Generate answer<br/>Groq → Alibaba, temperature 0.1]
    A6 --> A7[4.7 Check citation markers,<br/>highlights, confidence]
    A7 --> Ans([Answer + highlighted sources])
    A7 --> H[(D1 messages + citations)]
```

## Level 2: process 7, live voice conversation

```mermaid
flowchart LR
    Mic([Microphone]) --> V1[7.1 Voice activity detection<br/>in the browser]
    V1 -- "utterance, 16 kHz WAV" --> V2[7.2 Transcribe<br/>whisper-voice: faster-whisper]
    V2 -- "empty, echo or stop" --> V0([Resume or end the reply])
    V2 -- "question text" --> V3[7.3 Ask through process 4<br/>same RLS, history, citations]
    V3 --> H[(D1 messages + citations)]
    V3 -- "streamed answer" --> V4[7.4 Split into sentences]
    V4 --> V5[7.5 Synthesize each sentence<br/>whisper-voice: Kokoro, max 600 chars]
    V5 -- "WAV audio" --> V6[7.6 Play in order<br/>echo-cancelled loopback]
    V6 --> Spk([Speaker])
```

Audio is processed in memory and never stored. When the user speaks while the reply plays, the reply
pauses; a real question replaces it, "stop" ends it, and an empty transcript or echo resumes it.

## Trust boundaries

- **Untrusted input** (uploaded files, questions, audio, retrieved text, model output) is checked before
  use: files are staged, scanned and parsed in an isolated container; retrieved text is cleaned of
  instructions; model output is checked for invalid citations and injection.
- **Every user read of user data** goes through PostgreSQL row-level security, and every vector search
  result is re-checked against PostgreSQL before it reaches the model or the user.
- **Hosted LLM boundary**: only the question, recent turns of the same conversation and passages the
  user is authorised to see cross it. Documents, files, vectors and user records never do.
- **Guests** never see private documents and can never download files; they only receive excerpts from
  documents an admin marked as showcase.
- **Admins** are a trusted role: the ChromaDB console reads ChromaDB directly, so admins can read the
  text of every user's private chunks and export it. Original private files and conversations stay
  out of their reach. Every admin action is checked against the admin role and audit-logged.
- **Server operators** (database superuser, shell on the host) can read everything; documents and
  conversations are not encrypted at rest.
