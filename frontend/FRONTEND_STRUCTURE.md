# Frontend structure guide

React 19 + TypeScript + Vite 8 + Tailwind v4 + React Router 7 + Axios + Radix UI + lucide-react icons.
Firebase Web SDK for Google sign-in. Tests: Vitest + Testing Library.

## Run it

### Whole stack with Docker (recommended)

```bash
# from the repository root
cp .env.example .env                                      # once; fill in Firebase and GROQ_API_KEY
docker build -t rag-parser-sandbox:latest docker/parser   # once / after parser changes
docker compose up -d --build                              # the ollama container pulls nomic-embed-text itself
```

| Open | What |
| --- | --- |
| https://localhost | The app (Caddy → nginx in the `frontend` container → `/api` to the backend). Trust Caddy's local certificate once: `docker compose exec caddy caddy trust`, or accept the browser warning. |
| http://localhost:8000/docs | API docs (loopback only). |

Sign in with **Continue with Google** on `/login` (Firebase popup → `POST /api/v1/auth/firebase` → internal JWT session).
`.env` needs the public `VITE_FIREBASE_*` values (baked into the frontend build) and the server-side `FIREBASE_*`
Admin credentials (read by the backend). `localhost`, plus any production domain, must be listed under
**Firebase Console → Authentication → Settings → Authorized domains**.

After changing frontend code: `docker compose up -d --build frontend`.

### Frontend only (hot reload)

```bash
cd frontend
npm install
npm run dev          # http://localhost:3000, forwards /api/... to http://localhost:8000
```

The UI talks to the real backend by default. For demo data without a backend, set `VITE_USE_MOCK=true` in
`frontend/.env` and restart `npm run dev`.

`npm test` runs the Vitest suite; `npm run build` type-checks and builds.

## Routes

Defined in `src/App.tsx`; guards in `src/routes/guards.tsx`.

| Path | Page | Access |
| --- | --- | --- |
| `/` | `pages/landing.tsx`: about the project, guest questions over showcase documents | Everyone |
| `/login` | `pages/login.tsx`: Google sign-in | Signed-out users only (`GuestOnly`) |
| `/chat` | `pages/chat.tsx`: ask your documents, conversations, @mention a document, upload from the chat (`UploadPanel`), Dictate, Live voice (`LiveVoiceBar` in `components/voice/LiveVoiceOverlay.tsx`), Listen on each answer | Signed in (`RequireAuth`) |
| `/chats` | `pages/all-chats.tsx`: every conversation, pin and organise | Signed in |
| `/documents` | `pages/documents.tsx`: upload, live search, collections, retry, publish, delete | Signed in |
| `/documents/:documentId/view` | `pages/document-viewer.tsx`: full viewer for your own documents (PDF, image, text) | Signed in, owner |
| `/admin/users` | `pages/user-health.tsx`: per-user health, storage limit, wipe, un-quarantine, OCR outcomes | Admins (`RequireAdmin`) |
| `/admin/audit` | `pages/audit-log.tsx`: audit log | Admins |
| `/admin/chromadb` | `pages/chromadb-admin.tsx`: vector store status, collections, documents and chunk text (private included), export, integrity | Admins |
| `/admin/settings` | `pages/system-settings.tsx`: search mode and thresholds | Admins |

`/signup` and `/verify-email` redirect to `/login`; any other path redirects to `/chat`. When the session expires,
`SessionWatcher` in `App.tsx` shows a toast and returns to `/login`.

## Backend connection map

Every call goes through `src/services/` (pages never call axios or fetch directly). Requests carry the Bearer
token from `services/session.ts`; a 401 triggers one silent refresh (`POST /auth/refresh`), then a redirect to
`/login`. All paths below are under `/api/v1`.

| Service | Used by | Endpoints |
| --- | --- | --- |
| `authService` | Login, account menu | `POST /auth/firebase`, `POST /auth/logout`, `GET /users/me`, `DELETE /users/me`, `DELETE /users/me/private-collection` |
| `chatService` | Chat | `POST /chat/ask` (streamed, `Accept: text/event-stream`), `GET /chat/conversations`, `GET` / `DELETE /chat/conversations/{id}` |
| `chatAttachment` | (helper) | Accepted file types and preparation for files attached in chat |
| `documentService` | Documents, viewer, chat | `GET/POST /documents`, `POST /documents/upload-check`, `GET/PUT/DELETE /documents/{id}`, `POST /documents/{id}/retry`, `POST /documents/{id}/publish`, `GET /documents/{id}/content`, `GET /documents/{id}/download` |
| `collectionService` | Documents | `GET/POST /collections`, `PUT/DELETE /collections/{id}`, `PUT /documents/{id}` (`collection_id`) |
| `searchService` | Documents (live search) | `POST /retrieval/live` |
| `speechService` | Dictate, Live voice, Listen | `POST /speech/transcribe`, `POST /speech/synthesize` |
| `publicService` | Landing page | `GET /public/documents`, `GET /public/limits`, `POST /public/ask` |
| `adminService` | Admin pages | `GET /admin/audit-log`, `GET /admin/users`, `GET /admin/users/health`, `POST /admin/users/{id}/wipe`, `POST /admin/users/{id}/unquarantine`, `PUT /admin/users/{id}/storage-limit`, `PATCH /admin/documents/{id}/showcase`, `/admin/chromadb/*` (status, reconnect, collections, integrity, documents, bulk delete and download), `GET`/`PUT /admin/settings/search`, `POST /admin/settings/search/reset` |

The full endpoint list is in [docs/API_REFERENCE.md](../docs/API_REFERENCE.md); the chat stream format is in
[docs/API_CHAT.md](../docs/API_CHAT.md).

## Folder responsibilities

| Folder | Contents |
| --- | --- |
| `src/pages/` | Route-level screens (one file = one screen), each with a `*.test.tsx` |
| `src/layouts/` | `AppLayout` (sidebar + sticky header for signed-in pages), `AuthLayout` (sign-in page frame) |
| `src/routes/` | `guards.tsx`: `RequireAuth`, `RequireAdmin`, `GuestOnly` |
| `src/components/` | App components: chat (`Message`, `PromptComposer`, `AICitation`, `SourcesPanel`, `EvidenceInspector`, `Markdown`), documents (`UploadManager`, `UploadPanel`, `UploadTray`, `DocumentDrawer`, `CollectionsBar`, `LiveSearchResults`, `RejectionDialog`), viewers (`DocumentViewer`, `PdfViewer`, `ImageViewer`, `TxtViewer`), shell (`WorkspaceSidebar`, `PillNav`, `ThemeSwitch`, `AccountModal`, `Toast`, `Modal`, `ConfirmActionDialog`) |
| `src/components/admin/` | `OcrOutcomesPanel`; `chromadb/` tabs, inspector drawer and dialogs for the ChromaDB admin page |
| `src/components/ui/` | Radix-based primitives (dialog, drawer, switch, progress, toast, file drop…) |
| `src/components/glass/` | Glass-style toolbar, search input, filter pills, empty and error states |
| `src/components/al-edrisy/` | Third-party UI blocks (tables, skeletons, charts, menus, theme selector) |
| `src/hooks/` | `useSession`, `useUploadQueue` (uploads that survive page changes, wait on 429), `useLiveSearch`, `useVoiceRecorder` (Dictate), `useLiveVoice` (Live voice loop), `useReadAloud` (Listen), `useVoiceSounds`, `usePageSounds`, `useTheme`, `useMediaQuery`, `useFocusTrap`, `use-toast` |
| `src/services/` | Everything that talks to the backend or Firebase (table above), plus `liveAudio` (voice activity detection, sentence splitting, playback), `liveVoiceErrors`, `sounds`, `session`, `theme`, `config`, `mockData` |
| `src/types/` | Shared TypeScript types mirroring `backend/app/schemas/` (`chat`, `document`, `search`, `ocr`, `index`) |
| `src/utils/` | Formatting, upload stage labels and upload error messages |
| `src/styles/` | CSS by area: `app`, `workspace`, `components`, `sources`, `landing`, `auth`, `admin-pages`, `animations` |
| `src/assets/`, `public/images/` | Images imported by components / static files referenced by URL |

## Key flows

- **Upload:** `useUploadQueue` calls `uploadCheck` for the whole batch (up to 1,000 files), then `uploadDocument` per file;
  on 429 it waits for `Retry-After` and shows "Upload limit reached: continuing in N s" (AL-459). It polls
  each document's status (`pending` / `queued → scanning → processing → indexed`, or `failed` / `rejected`). The upload tray
  stays visible on every page.
- **Ask:** `chatService.ask` streams `status`, `token`, `done` and `error` events. The chat shows the status line
  while the backend routes and searches, then the answer with `[n]` citation chips, a sources panel and the
  evidence inspector. Follow-ups reuse `conversation_id`.
- **Dictate:** `useVoiceRecorder` records in the browser and `speechService.transcribeAudio` sends the clip to
  `POST /speech/transcribe`; the text lands in the composer.
- **Live voice:** `useLiveVoice` listens (`liveAudio.MicVad`), transcribes each utterance, asks through
  `chatService.ask`, splits the streamed answer into sentences and plays each one from `POST /speech/synthesize`.
  Speaking over the reply pauses it; a real question replaces it, "stop" ends it, echo resumes it. Esc closes the bar.
- **Listen:** `useReadAloud` reads one answer sentence by sentence with the same voice.
- **Preview:** `document-viewer.tsx` loads `GET /documents/{id}/content` for your own documents and picks the PDF,
  image or text viewer; the PDF and text viewers have a Lens magnifier toggle.
- **Citation panel:** `SourcePreviewPanel.tsx` opens a cited file next to the chat with the passage highlighted.
  Another user's public file arrives as its safe preview and is marked **View only** (no download, no full viewer);
  another user's private file shows the passage only.

## Adding things

| Slot | Where it plugs in |
| --- | --- |
| New page | Add the route in `App.tsx` with the right guard, a service in `src/services/`, types in `src/types/`, and a `*.test.tsx` |
