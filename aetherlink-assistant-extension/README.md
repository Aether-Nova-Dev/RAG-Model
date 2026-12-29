# AetherLink Assistant (browser extension)

A side panel for the university Moodle LMS sites (`lms.final.edu.tr` and `lms1` to `lms6.final.edu.tr`). It lists your enrolled courses, sends
their files into your AetherLink collections, and lets you ask questions about them, typed or by voice,
without leaving the LMS. It talks to the same backend API as the AetherLink web app and uses the same
account. Merged in PR #148.

Built with [Extension.js](https://extension.js.org) and React. One source tree builds for Chrome, Edge
(Manifest V3 side panel) and Firefox (Manifest V2 sidebar).

## What it does

The panel has three pages:

| Page | What you can do |
| --- | --- |
| **Courses** | Lists your enrolled Moodle courses and each course's files. Send one file, or every file of a course into its own collection. Each file shows its status: *Sending…*, *Sent ✓*, *Duplicate*, *Not supported* or *Retry*. |
| **Documents** | Your AetherLink collections and documents: status, open a file in a tab, delete a file, rename or delete a collection. |
| **Ask AI** | Ask questions about your own documents, limited to one collection or to chosen files. Answers come from the normal `/chat/ask` pipeline. Chat history, voice dictation, Live voice (speak and hear the answer), and Listen (read an answer aloud). |

On an LMS page the extension also adds a small movable AetherLink button that opens the panel. On Firefox,
the panel opens from the toolbar button instead, because Firefox only allows a sidebar to open from a
direct click.

## How it connects

```text
Moodle tab (lms*.final.edu.tr)          AetherLink web app tab (https://localhost or :3000)
  │ your Moodle login (cookies)            │ sessionStorage "aether.session" (your AetherLink login)
  ▼                                        ▼
  extension side panel ── Bearer token ──▶ AetherLink backend /api/v1 (default http://127.0.0.1:8000)
```

- **Moodle:** the panel reads the `sesskey` from the open LMS tab, then calls Moodle's own AJAX service
  (`core_course_get_enrolled_courses_by_timeline_classification`) and the course resources page, with your
  existing Moodle cookies. No Moodle password is stored or sent anywhere.
- **AetherLink login:** the extension has no login of its own. It copies the access and refresh token from
  an open, signed-in web app tab (`https://localhost`, `http://localhost:3000` or `http://127.0.0.1:3000`).
  On a 401 it first re-reads that tab, then uses the refresh token (`POST /auth/refresh`). *Sign in* opens
  the web app's login page; *Sign out* also clears the session in those tabs.
- **Backend calls used:** `/collections`, `/documents` (list, upload, delete, `/content`),
  `/chat/ask`, `/chat/conversations`, `/speech/transcribe`, `/speech/synthesize`, `/auth/refresh`.

## Install and load it (development)

Prerequisites: Node.js and npm, and the AetherLink stack running (`docker compose up -d` from the repo root,
or the local backend on port 8000).

```bash
cd aetherlink-assistant-extension
npm install
npm run dev                      # opens a fresh browser profile with the extension, reloads on every edit
npm run dev -- --browser=firefox
npm run dev -- --browser=edge
```

To load a production build into your normal browser:

| Command | Folder | Where to load it |
| --- | --- | --- |
| `npm run build` | `dist/chromium` | `chrome://extensions`, turn on Developer mode, *Load unpacked* |
| `npm run build:edge` | `dist/edge` | `edge://extensions`, turn on Developer mode, *Load unpacked* |
| `npm run build:firefox` | `dist/firefox` | `about:debugging#/runtime/this-firefox`, *Load Temporary Add-on*, pick `manifest.json` |

Then:

1. Sign in to the AetherLink web app in a tab (`https://localhost` for the Docker stack, or
   `http://localhost:3000` for `npm run dev`).
2. Open your university LMS (for example `lms3.final.edu.tr`) and sign in to Moodle.
3. Click the AetherLink toolbar button (or the button on the LMS page) to open the panel.

## Security and privacy

- **Where it runs:** the panel is enabled only on LMS tabs. On Chromium it closes when you switch to any
  other site.
- **Hosts:** permissions are limited to the university LMS sites (`lms.final.edu.tr`, `lms1` to `lms6.final.edu.tr`) and localhost (backend `:8000`, web app `:3000`
  and `https://localhost`).
- **Uploads are always private** (`visibility=private`), and Ask AI searches only your own documents
  (`include_public: false`). The backend's normal rules still apply: owner-scoped queries, RLS, the
  sandboxed parser and the virus scan.
- **Files are checked before they are sent:** PDF, DOCX, PPTX, TXT, PNG or JPG; the file's first bytes must
  match its type, and names with two file types (`notes.exe.pdf`) are refused. The server locks an account
  after 5 refused files in 10 minutes, so the extension stops such files itself
  ([src/lib/file-check.ts](src/lib/file-check.ts)).
- **Tokens:** kept in `chrome.storage.local` of the extension, the same tokens as the web app session.

## Limits

- Works only with the university LMS sites (`lms.final.edu.tr`, `lms1` to `lms6.final.edu.tr`) and a local AetherLink stack.
  `lms1` and `lms2` point to a campus address, so they open only on the campus network or VPN. The backend address
  (`http://127.0.0.1:8000`) and the web app address (`http://localhost:3000`) are defaults in
  [src/lib/rag-api.ts](src/lib/rag-api.ts), and there is no settings screen to change them yet.
- Loaded by hand from a build. It is not published in any browser store.
- Moodle files of other types (PPT, XLSX, CSV and others) are shown as *Not supported* and are not sent.
- The normal upload limits apply: 1 GB per file, 60 files a minute and 2 GB an hour, and your storage quota.

## Code map

| Path | What it is |
| --- | --- |
| [src/manifest.json](src/manifest.json) | The real manifest. Keys prefixed `chromium:` or `firefox:` apply to that browser only |
| [src/background.ts](src/background.ts) | Turns the side panel on only for LMS tabs, opens it from the page button |
| [src/sidebar/](src/sidebar/) | The panel: `SidebarApp.tsx` and its styles |
| [src/components/](src/components/) | Panel pieces: `CoursesPanel`, `CollectionsPanel`, `AskPanel`, `ChatHistory`, `LiveVoiceBar`, `TopBar` |
| [src/lib/rag-api.ts](src/lib/rag-api.ts) | AetherLink API calls, token sync and refresh, Moodle course and file reading |
| [src/lib/file-check.ts](src/lib/file-check.ts) | File type and content check before upload |
| [src/lib/liveAudio.ts](src/lib/liveAudio.ts), [src/hooks/useLiveVoice.ts](src/hooks/useLiveVoice.ts) | Live voice: microphone, turn detection, playback |
| [src/content/scripts.ts](src/content/scripts.ts) | Runs on the LMS: the movable AetherLink button |
| [src/content/rag-sync.ts](src/content/rag-sync.ts) | Runs on the web app: hands the AetherLink login to the extension |

Files from the first version and the starter template, kept for reference (the panel does not load them):
- **First version** ("AetherLink LMS Assistant" 0.2.0, a toolbar popup): the root `manifest.json`,
  `popup.html`, `popup.js` and `content_rag.js`. Its Moodle sync, token refresh and session sync were
  carried over into `src/lib/rag-api.ts` and `src/content/rag-sync.ts`. Extension.js builds from
  `src/manifest.json`, so these files are not part of the build.
- **Starter template** (Extension.js "chat" template): [src/lib/client.ts](src/lib/client.ts),
  [src/components/ApiKeyForm.tsx](src/components/ApiKeyForm.tsx),
  [src/components/PageToggle.tsx](src/components/PageToggle.tsx),
  [src/lib/page-context.ts](src/lib/page-context.ts), the `src/components/ui/` components and
  `STORE.md` (the store-listing starter).

Working notes for coding agents are in [AGENTS.md](AGENTS.md).
