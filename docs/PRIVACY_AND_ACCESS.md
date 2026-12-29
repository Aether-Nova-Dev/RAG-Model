# Privacy and access: who can see what

This page answers one question plainly: **which data can each kind of person see?** Older documents
said "no user can ever see another user's private documents" and "owner only". That is true for
other **users**. It is **not** the whole story for **administrators** and for whoever runs the
server. The full picture is below, checked against the code and the live PostgreSQL policies on
`develop` (27 Dec 2026).

## Summary

| Who | Another user's private documents | Another user's conversations |
|---|---|---|
| Guest (not signed in) | No. Guests see only excerpts of public documents an admin marked as showcase | No |
| Signed-in user | No. Search, chat, preview and download all return nothing or 404 | No |
| **Administrator** | **Yes, the text.** The ChromaDB admin console shows the full, unredacted text of every chunk of every private document, with the owner's email and name, and can export those chunks. It **cannot** open or download the original private file | No. Conversations, messages and citations are owner-only in PostgreSQL, admins included |
| Server operator (database superuser, shell access to the host) | Yes, everything: files on disk, chunk text, vectors | Yes |

Private documents are therefore **private from other users**, not from the people who run the
service. This is a deliberate decision (see "Decision" below). Users should be told this in plain words (see "What to tell users" below).

## What a user can see

Enforced twice: in the API, and by PostgreSQL row-level security (RLS), because the app connects as
the non-superuser role `rag_app` with `app.user_id` / `app.user_role` set per transaction.

| Data | Own | Other users' public | Other users' private |
|---|---|---|---|
| Document record (`GET /documents`, `/documents/{id}`) | Yes, with `user_id` | Yes, `user_id: null` | No (404) |
| Viewer (`GET /documents/{id}/content`) | Yes, the file itself (a PPTX as its PDF slide preview) | **View only, as the safe preview copy** built in the sandbox, never the original. Each view is audit-logged (`public_document_viewed`); 404 until the document is indexed with a preview. Admins get the same | No (404) |
| Original file (`GET /documents/{id}/download`) | Yes | **No** (404, audit entry `download_blocked`) | No (404) |
| Search and chat passages | Yes | Yes | No: private vectors live in `user_{id}_private`, every private read uses `private_owner_filter()`, and every hit is re-checked against PostgreSQL (`query_authorized_chunks`) |
| Collections, conversations, messages, citations | Yes | No | No |
| Live voice and dictation | Own audio only; it is not stored | | |

Guests: the only policy that matches a guest is `documents_guest_select_policy` (public +
`showcase` + `indexed`). They get excerpts of at most 400 characters and can never download.

## What an administrator can see and do

Admin endpoints check the role in the API (`AdminUser`), and PostgreSQL checks `app.user_role =
'admin'` where a policy depends on it. Every admin write listed below is written to the security audit
log.

| Area | An admin can | An admin cannot |
|---|---|---|
| **ChromaDB console** `/admin/chromadb` | List every collection, including every user's `user_{id}_private`; list private documents with the owner's email and name; read **every chunk of a private document, full unredacted text** (`GET /admin/chromadb/documents/{collection}/{document_id}`); export chunks of any document as CSV, JSON, JSONL, Markdown or XML (`bulk-download`, audited as `chromadb_documents_downloaded`); delete vectors or whole collections (audited) | Download the **original file** of another user's private document: `bulk-download` with `format=original` returns 403 "Restricted: private document belongs to another user" |
| **User health** `/admin/users` | See every account's email, full name, role, status, quarantine flag, document count, storage used, storage limit and last activity | Read the documents behind those numbers through the normal API. The counts come from the `admin_user_health_stats` database function, which returns numbers only |
| **Accounts** | Change roles (including making another admin), lift a quarantine, set a per-user storage limit, wipe all of a user's data | Undo a wipe |
| **Audit log** `/admin/audit` | Read every security event: user id, event type, file name, reason and the **decrypted IP address** (stored AES-256-GCM encrypted at rest) | Delete events (only rows older than 90 days are removable) |
| **Public documents** | Update or delete any public document, pick showcase documents for guests | Change a document's owner or visibility (blocked by a trigger) |
| **System Settings** `/admin/settings` | Switch search between hybrid, semantic and keyword, set relevance thresholds and `top_k` (audited) | |
| **Documents in PostgreSQL** | Read public documents and their own | Read other users' private document rows, chunks or images (RLS: `documents_select_policy`, `document_chunks_select_policy`) |
| **Conversations** | Their own | Read anyone else's conversations, messages or citations (`*_owner_policy`, no admin exception) |

Why the ChromaDB console can read private text: ChromaDB has no row-level security of its own, and the
console talks to ChromaDB directly to inspect, repair and export the vector store (integrity checks,
orphan clean-up, re-index decisions). Only the original-file download is restricted in code
(`_resolve_original_file_status` in `services/chroma_admin.py`).

## What the server operator can see

Nothing below is encrypted at rest except audit-log IP addresses:

- **Files**: originals, previews and extracted images on the `uploads_data` volume.
- **PostgreSQL**: the `postgres` superuser bypasses RLS (migrations, the integrity check and test
  teardown use it). Document text is in `document_chunks.content`, conversations in `messages`.
- **ChromaDB**: no authentication; it listens on `127.0.0.1:8001`, so anyone with a shell on the host
  can read every collection.
- **Redis**: job queue, token blacklist and rate-limit counters (no document text).

## What leaves the server

| Sent to | What | Never sent |
|---|---|---|
| Groq, then Alibaba Cloud (hosted answer models) | The question, recent turns of the same conversation, only the passages the asker is allowed to see, and the names of the asker's own collections and of the files in the chat's scope (since PR #150) | Files, whole documents, vectors, other users' data |
| Firebase Authentication | The sign-in exchange (Google account) | Documents, questions |

Embeddings (Ollama), OCR (`whisper`) and speech (`whisper-voice`) run in our own containers.

## What to tell users

Suggested wording for the UI and the presentation:

> Your private documents are visible only to you among users. Administrators of this service can
> inspect the indexed text of all documents for maintenance and security, but cannot download your
> original private files or read your conversations. Questions and the passages used to answer them
> are processed by a hosted AI provider.

## Where this is enforced

| Rule | Code or policy |
|---|---|
| Admin role check | `backend/app/api/deps.py` (`AdminUser`), router-level guard in `api/v1/admin_chroma.py` |
| Private document rows | `documents_select_policy` (migration `f4a7d91c3e21`) |
| Private chunk rows | `document_chunks_select_policy` (`5e6f7a8b9c0d`) |
| Conversations, messages, citations | `conversations_owner_policy`, `messages_owner_policy` (`9b2c3d4e5f6a`), `citations_owner_policy` (`d1e2f3a4b5c6`) |
| Audit log admin-only read | `security_audit_log_select_policy` (`9a1b2c3d4e5f`) |
| Health numbers without document access | `admin_user_health_stats(uuid[])` (`f2a8c41d9b37`) |
| Original file restriction in the admin console | `services/chroma_admin.py` → `_resolve_original_file_status` |
| Owner-only download for users | `api/v1/documents.py` (`download`), audit event `download_blocked` |
| Other users see a public document only as its safe preview | `api/v1/documents.py` (`stream_document_content`), audit event `public_document_viewed` |

## Decision (27 Dec 2026)

Admins keep full access to chunk text, private documents included. This is by design: the ChromaDB
console exists so administrators can inspect, repair and export the whole vector store. It is not a
bug and is not planned to change. What stays restricted: other users' private **original files**
(403 in the console, 404 on download) and other users' **conversations** (owner-only RLS). Any future
change to admin visibility must update this page.
