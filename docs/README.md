# Aether Link documentation

Everything here describes the code on `develop`. Start with the [project README](../README.md) for setup.

## Start here

| Document | What it covers |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, code map, auth, upload queue and processing, search and System Settings, chat, voice, frontend routes, privacy, storage, database workflow, testing, requirements map, known gaps |
| [PRIVACY_AND_ACCESS.md](PRIVACY_AND_ACCESS.md) | Who can see what: guests, users, **admins** (they can read private chunk text in the ChromaDB console) and server operators; what leaves the server |
| [AI_PIPELINE.md](AI_PIPELINE.md) | Models, ingestion steps, question-answering steps, AI security, settings, evaluation results |
| [CHANGELOG.md](CHANGELOG.md) | Every merged pull request, by month |

## Reference

| Document | What it covers |
|---|---|
| [API_REFERENCE.md](API_REFERENCE.md) | Every endpoint, its auth and what it returns |
| [API_CHAT.md](API_CHAT.md) | Chat / Q&A API in detail: request, streaming events, errors, guest limits |
| [CONFIGURATION.md](CONFIGURATION.md) | Every setting with its default, grouped by area |
| [ERD.md](ERD.md) | Database tables, columns, constraints, functions, RLS, migration chain |
| [DFD.md](DFD.md) | Data flow diagrams: context, level 1, level 2 for processing, answering and live voice |

## Features in depth

| Document | What it covers |
|---|---|
| [RETRIEVAL_AUTHORIZATION.md](RETRIEVAL_AUTHORIZATION.md) | How every retrieved chunk is re-checked against PostgreSQL RLS |
| [RELEVANCE_THRESHOLD.md](RELEVANCE_THRESHOLD.md) | Distance threshold and the no-results signal |
| [RERANKING.md](RERANKING.md) | Optional cross-encoder re-ranking |
| [LARGE_UPLOADS.md](LARGE_UPLOADS.md) | Every limit a file passes, set for 1 GB uploads |
| [USER_HEALTH.md](USER_HEALTH.md) | Admin user health dashboard |

## Evaluation and test reports

| Document | What it covers |
|---|---|
| [EVALUATION.md](EVALUATION.md) · [evaluation_results.json](evaluation_results.json) | RAG evaluation run (FR-052 – FR-056) |
| [OCR_ACCURACY_ADAPTIVE.md](OCR_ACCURACY_ADAPTIVE.md) | Adaptive OCR accuracy |
| [HANDWRITING_OCR_SPIKE.md](HANDWRITING_OCR_SPIKE.md) | Handwriting OCR engines compared (AL-425): accuracy, speed, RAM, decision |
| [FR-057_SECURITY_ISOLATION_REPORT.md](FR-057_SECURITY_ISOLATION_REPORT.md) | Security and isolation test coverage |

## Diagrams and slides

| Folder / file | Contents |
|---|---|
| [erd/](erd/) | `01_ERD_database` (.mmd source, .png) |
| [dfd/](dfd/) | `02`–`06` data flow diagrams (.mmd source, .png) |
| [ai_pipeline.mmd](ai_pipeline.mmd) · [ai_pipeline.png](ai_pipeline.png) | AI pipeline overview |
| [presentation/](presentation/) | Slides 01–06 as PNG; HTML sources in `presentation/src/` |
| [tools/render_docs.py](tools/render_docs.py) | Renders the slides and diagrams to PNG |
| [../DESIGN.md](../DESIGN.md) · [../PRODUCT.md](../PRODUCT.md) | UI design rules and product context (roles, routes, copy rules) |

### Re-rendering images

The `.mmd` and `.html` files are the sources; the PNGs are generated from them. After editing a source:

```bash
python -I docs/tools/render_docs.py            # everything
python -I docs/tools/render_docs.py slides     # presentation only
python -I docs/tools/render_docs.py diagrams   # ERD, DFDs, AI pipeline
```

Needs Chrome or Edge, Pillow, and internet access for Mermaid (pinned with an SRI hash).
Keep the Mermaid blocks in `ERD.md` / `DFD.md` and their `.mmd` files identical.

## Keeping docs current

When a PR changes behaviour, update in the same PR:

- a new endpoint: `API_REFERENCE.md` (and `API_CHAT.md` for chat)
- a new setting: `CONFIGURATION.md`
- a new table or column: `ERD.md` and `erd/01_ERD_database.mmd`, then re-render
- a new flow or service: `ARCHITECTURE.md`, `DFD.md`, and the slide if it changes the picture
- a change to who can see what (admin views, exports, new roles): `PRIVACY_AND_ACCESS.md`
- a merged PR: one row in `CHANGELOG.md`
