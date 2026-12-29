# Aether Link: presentation slides

`AetherLink_Data_Flow.pptx` is a 13-slide deck (16:9) for the class presentation. It is kept only on the presenter's
machine: `.gitignore` keeps `docs/presentation/*.pptx` out of the repository, so GitHub has the PNGs below. Each slide is
one flow of our own system. Its steps appear click by click in the order the data moves, with the real limit at every
step and what a person gets when they pass it. Each slide is also exported as a 1920×1080 PNG. Numbers match the code on
`develop` (December 2026): the defaults in `backend/app/core/config.py`, [EVALUATION.md](../EVALUATION.md) and
[OCR_ACCURACY_ADAPTIVE.md](../OCR_ACCURACY_ADAPTIVE.md). PowerPoint (.pptx) upload is shown as supported; it comes from
the `muhammad-ayyan-pptx` branch.

Colour key: yellow chip = a limit; red box = the request stops here (code and message); amber = it waits or falls back;
grey = something is dropped, but the request goes on.

| Slide | What it shows |
| --- | --- |
| [slide-01](slide-01.png) | Title, contents and colour key |
| [slide-02](slide-02.png) | System map: upload lane, ask lane and shared storage, with the limit on every part |
| [slide-03](slide-03.png) | Guest, user and admin: what each can and cannot do, their limits and storage (none / 1 GB / 1 GB) |
| [slide-04](slide-04.png) | Sign-in (Firebase → our 24 h / 7-day tokens) and the check on every request (401, 503 fail closed) |
| [slide-05](slide-05.png) | Upload gate: 1 GB per file, 60 files/min · 2 GB/hour, type, SHA-256 duplicate, 1 GB per user, with a storage example |
| [slide-06](slide-06.png) | Background processing: queue, ClamAV, parser sandbox, OCR, near-duplicate, 400 / 80 chunks, 768-number vectors |
| [slide-07](slide-07.png) | OCR pipeline: image extraction limits, Tesseract → handwriting route → RapidOCR fallback below quality 0.70 |
| [slide-08](slide-08.png) | Ask, part 1: length and rate limits, intent router, vector search (owner filter) and BM25 keyword search |
| [slide-09](slide-09.png) | Ask, part 2: merge to top 6, injection cleaning, relevance margin, evidence rule, prompt budget, the four-model answer chain |
| [slide-10](slide-10.png) | Voice: 10 MB recordings, faster-whisper, the same Ask pipeline, Kokoro speech (600 chars, 120/min) |
| [slide-11](slide-11.png) | LMS extension: Moodle session, file check before sending (PPTX included), the server's full re-check, a collection per course |
| [slide-12](slide-12.png) | Admin: role check, storage limits 1 MB – 1 TB, quarantine, ChromaDB console, audit log; what admins cannot see |
| [slide-13](slide-13.png) | Every limit, who it applies to and what happens when it is passed |

## Editing

The deck and the PNGs are generated together by a Node script (pptxgenjs for the deck, headless Chrome for the PNGs).
The script is kept outside the repository; ask the team lead for it before editing a slide.

`docs/tools/render_docs.py` no longer builds these slides; it only renders the diagrams.

Glossary: distance = how different two meanings are (0 = identical); similarity = 1 − distance;
RLS = PostgreSQL row-level security; OCR = reading text from images.
