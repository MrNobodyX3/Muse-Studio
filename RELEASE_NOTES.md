**1.1.3** aligns all Meta Model API integrations with the latest `dev.meta.ai/docs` specifications, hardens realtime voice and batch ASR, and adds SAM 3.1 visual overlays and new Inspector controls.

## Downloads (Windows)

- **`Muse.Studio.Setup.1.1.3.exe`** *(Recommended)* — Full Windows installer with Start Menu/Desktop shortcuts and a clean uninstaller. Works seamlessly with the in-app **Update** button.
- **`Muse.Studio.1.1.3.exe`** — Portable version. No installation required; just download and run from any folder.
- `Muse.Studio.Setup.1.1.3.exe.blockmap` and `latest.yml` are internal metadata files used for automatic updates — no need to download them manually.

## What's New in 1.1.3

- **SAM 3.1 Visual Overlays & Video Preview**: Added color-coded SVG bounding-box, point, and mask polygon overlays with label/confidence pills and a **Show Overlays** toggle in **Segment Studio**, plus video source selection/preview, `stream: true` SSE tracking, and `<Nf>` token parsing.
- **Expanded Inspector Controls**: Exposed **Web Search** (`tools: [{ type: 'web_search' }]`), **Response Format** (`Auto` / `JSON Object`), **Top P**, and **Seed** for Reasoning models, plus **Output Format** (`webp` / `png` / `jpeg`) and **Reasoning Strength** (`low` / `high`) for Image models.
- **Meta Model API Alignment**: Updated `muse-video-2.0` (`720p` and 7 aspect ratios), `muse-image-2.0` (`4:3`, `3:4`, `21:9`, `output_format`, `safety_identifier`), `sam-3.1` 50-frame minimum billing floor, `web_search` cost tracking, and `max_completion_tokens` in Reasoning API.
- **Batch ASR & Realtime Voice Hardening**: Updated `/v1/asr/transcribe` multipart `request` JSON + `audio` payload with WAV/Ogg Opus validation; fixed `preseeded_history` schema, `session.created` send-gating, interleaved speaker transcript merging, and `persistedLineIdsRef` lifecycle in Mixed Realtime Voice.
- **Core Reliability & Mixed Studio Fixes**: Added exponential backoff retries for transient `5xx`/network errors, Meta error envelope & `x-ratelimit-*` parsing, SSE idle timeouts, proper `AbortError` cancellation handling, Mixed Chat `temperature`/`maxTokens` forwarding, generation DAG cancellation, and `free_text` Spark action schema alignment.
