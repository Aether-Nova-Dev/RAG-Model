# Chat / Q&A API (FR-028 and later)

Ask a question about your documents and get an answer grounded in them, with numbered citations.
Schemas: `backend/app/schemas/chat.py`. Code: `backend/app/api/v1/chat.py`, `backend/app/services/qa.py`.
Updated 29 Dec 2026 (`develop` `098201c`, after PR #150). How the answer is built: [AI_PIPELINE.md](AI_PIPELINE.md).

## `POST /api/v1/chat/ask`

Requires `Authorization: Bearer <access token>`. Limited to `CHAT_RATE_LIMIT_PER_MINUTE` (30) questions
per user per minute.

### Request

```json
{
  "question": "How quickly must a data incident be reported?",
  "conversation_id": null,
  "include_public": true,
  "include_private": true,
  "collection_ids": ["3f0c…"],
  "document_ids": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `question` | string, 1-4000 chars | Required; whitespace-only is rejected (422). `@filename` limits the search to that document, if it is inside the scope |
| `conversation_id` | uuid or null | Omit for a new conversation; the response returns the id to reuse. Must be your own (else 404) |
| `include_public` / `include_private` | bool | Which documents may be used; default both. A hard limit: naming a document with `@` does not widen it (since PR #150) |
| `collection_ids` | list of uuid, 1-100, optional | Only documents in these collections. Every id must be one of **your** collections, else 404. A new conversation started with exactly one collection is **locked** to it (see below) |
| `document_ids` | list of uuid, 1-100, optional | Only these documents (the file picker in the chat). Combined with `collection_ids` and the visibility flags |

**Scope (PR #150).** The backend turns `collection_ids`, `document_ids` and the two visibility flags into
the list of matching **indexed** documents, in PostgreSQL, before anything is searched
(`resolve_scope_context` in `services/retrieval_filters.py`). A scope can only narrow what you may read,
never widen it. If nothing matches, the search is not run unscoped: the answer is the normal "not
enough information" reply. When files are picked by hand, their best passages are used even below the
usual similarity cut-off. The scope's collection and file names are also given to the model as untrusted
metadata, so it can answer questions such as "which collection am I in?" (see
[AI_PIPELINE.md](AI_PIPELINE.md)).

**Collection lock.** A conversation started with one collection stores it in `conversations.collection_id`.
Later questions in that conversation use that collection. Sending a different `collection_ids` returns
409 "This conversation is locked to its collection. Start a new chat to switch collections.", and sending
`collection_ids` to a conversation without a collection returns 409 "This conversation is scoped to all
documents. Start a new chat to scope to a specific collection." Deleting the collection unlocks its
conversations (`collection_id` becomes null).

### Response: `Accept: application/json`

```json
{
  "conversation_id": "5b1c…",
  "message_id": "9e0a…",
  "answer": "Employees must report any suspected data incident to the security desk within 24 hours [1].",
  "sources": [
    {
      "marker": 1,
      "document_id": "a91d…",
      "document_name": "HR Handbook 2026.pdf",
      "page": 7,
      "section": null,
      "source_type": "text",
      "text": "Data protection. Employees must report any suspected data incident…",
      "score": 0.6448,
      "highlight": "Employees must report any suspected data incident within 24 hours."
    }
  ],
  "insufficient": false,
  "uncertain": false,
  "uncertain_reason": null,
  "injection_detected": false,
  "comparison": null,
  "rewritten_question": null,
  "intent": "document_query",
  "answer_source": "documents",
  "timings_ms": {"router_ms": 310.2, "retrieval_ms": 120.5, "ttft_ms": 640.0, "total_ms": 1900.3},
  "collection_id": "3f0c…"
}
```

| Field | Meaning |
| --- | --- |
| `sources` | Only the passages the answer cites; `marker` matches the `[n]` in `answer`. Render `[n]` as a tag that opens the passage in the evidence inspector (FR-045) |
| `source_type` | `"ocr"` when the passage was read from an image |
| `score` | Similarity 0-1 (1 − cosine distance) |
| `highlight` | The sentence of `text` that supports the answer; `null` when none matches |
| `insufficient` | No relevant passage, or the model found no answer in them. `answer` is "The uploaded documents do not contain enough information to answer this question." and `sources` is empty (FR-032) |
| `uncertain` / `uncertain_reason` | Weak or single-passage support: show the "Uncertain" badge (FR-046) |
| `injection_detected` | A retrieved passage contained instructions aimed at the assistant; they were removed before the model saw it (FR-051). If the model output itself looks compromised, the answer is withheld |
| `comparison` | For "compare / differ / agree" questions: `relation` (`agree`, `differ`, `contradict`, `unrelated`), `documents`, and `pairs` with quotes from each document |
| `rewritten_question` | The standalone version of a follow-up that was used for search, if any |
| `intent` | `conversational`, `general_knowledge`, `document_query` or `out_of_scope` (router decision, PR #112) |
| `answer_source` | `documents` (with citations), `general` (no citations), `conversational`, `refusal` |
| `timings_ms` | Stage timings for diagnostics; keys may vary |
| `collection_id` | The collection this conversation is locked to; `null` for a conversation over all documents |

Responses never contain `user_id` or other ownership metadata.

### Response: `Accept: text/event-stream` (streaming)

```
event: status
data: {"stage": "routing"}

event: status
data: {"stage": "searching"}

event: status
data: {"stage": "generating"}

event: token
data: {"text": "Employees must report "}

event: token
data: {"text": "within 24 hours [1]."}

event: done
data: { …the same object as the JSON response… }
```

Show `status` stages as progress, append `token` texts as they arrive, then **replace** the shown text
with `done.answer` (the final answer has invalid markers removed). On failure the stream ends with
`event: error` / `data: {"detail": "…"}`. The turn is saved only when `done` is sent.

### Errors

| Status | When | `detail` |
| --- | --- | --- |
| 401 | Missing, invalid or revoked token | `Not authenticated` |
| 403 | Account quarantined or wiped while answering | `User account is quarantined or inactive` |
| 404 | `conversation_id` is not yours or does not exist | conversation not found |
| 404 | A `collection_ids` entry is not one of your collections | `Collection not found` |
| 409 | `collection_ids` does not match the conversation's collection lock | see "Collection lock" above |
| 422 | Empty or too long question | validation message |
| 429 | Over the per-minute limit (`Retry-After` header) | `Too many messages sent. Please wait a moment before trying again.` |
| 503 | Search (embeddings / vector store / authorization) unavailable | `Search is unavailable right now. Please try again in a moment.` |
| 503 | Every answer provider failed | `The answer service is unavailable right now. Please try again in a moment.` |
| 503 | The turn could not be saved | safe message |

## Conversations

| Endpoint | Returns |
| --- | --- |
| `GET /api/v1/chat/conversations` | Your conversations: `id`, `title`, `created_at`, `updated_at`, `message_count`, `collection_id`, `collection_name` (the web app groups the history by collection) |
| `GET /api/v1/chat/conversations/{id}` | One conversation with its messages (sources, flags, comparison, intent per message), plus `collection_id` and `collection_name` |
| `DELETE /api/v1/chat/conversations/{id}` | 204; deletes the conversation, its messages and citations |

Owner-only (RLS); another user's id, including an admin's request, returns 404.

## Public landing page: `POST /api/v1/public/ask` (no sign-in)

Guests on `https://<host>/` ask questions over **showcase documents only**: public, indexed documents an
admin selected (`PATCH /api/v1/admin/documents/{id}/showcase` with `{"showcase": true}`).

* Request: `{"question": "..."}` (at most `PUBLIC_QUESTION_MAX_CHARS`, default 500). JSON only, no
  streaming, no conversation, nothing stored.
* Response: the same `ChatAnswer` shape, but each source `text` is an excerpt of at most
  `PUBLIC_SOURCE_MAX_CHARS` (400) centred on `highlight`. No file, path, owner or download link is returned.
* `GET /api/v1/public/documents` lists the showcase document names; `GET /api/v1/public/limits` returns
  the visitor's remaining free questions.
* Limits: counted per browser (anonymous random-id cookie) — `PUBLIC_ASK_PER_MINUTE` (3) and
  `PUBLIC_ASK_PER_DAY` (5) — with a higher ceiling per IP: `PUBLIC_ASK_PER_IP_MINUTE` (30),
  `PUBLIC_ASK_PER_IP_DAY` (150). Over the limit is `429` with `Retry-After`. If Redis is down the endpoint
  fails closed (`503`).
* Switch off with `PUBLIC_ASK_ENABLED=false` (the endpoints return `404`).

Enforcement is in PostgreSQL, not only in code: guests run with `app.user_id` empty and
`app.user_role = 'guest'`, and the only policy that matches is `documents_guest_select_policy`
(public + showcase + indexed). A trigger lets only admins change `showcase`, and a CHECK keeps it on
public documents only. ChromaDB is searched only inside the allowed document ids, and every hit is re-checked.

## Ask-only access: downloads

`GET /api/v1/documents/{id}/download` is **owner only**, for admins too (an admin can still export a
*public* original from the ChromaDB console, never another user's private one). Other users can ask about a public document, see
the cited passages and view the document from a citation (`GET /documents/{id}/content`): they get
only the **safe preview copy** built in the sandbox (PDF, PNG, JPG or TXT; a DOCX or PPTX arrives as its PDF
preview), never the original, and each view is audit-logged as `public_document_viewed`. A public
document without a preview yet (older uploads; re-index builds one) returns `404`. Downloading the
original returns `404` (the same as a missing document) and is written to the audit log as
`download_blocked`.
