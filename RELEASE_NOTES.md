## Downloads (Windows)

- **`Muse.Studio.Setup.1.1.0.exe`** *(Recommended)* — Full Windows installer with Start Menu/Desktop shortcuts and a clean uninstaller. Works seamlessly with the in-app **Update** button.
- **`Muse.Studio.1.1.0.exe`** — Portable version. No installation required; just download and run from any folder.
- `Muse.Studio.Setup.1.1.0.exe.blockmap` and `latest.yml` are internal metadata files used for automatic updates — no need to download them manually.

## New Features

- **Mixed Spark Chat tab**: multi-chat creative workspace powered by Meta reasoning models with inline image/video/voice/segment generation cards, chained `dependsOn` workflows, interactive clickable questions (`single_select`, `multi_select`, `free_text`), and a Chats/Assets sidebar toggle. Uses the `/v1/responses` endpoint with full model and reasoning effort selection in the Inspector.
- **Video Extend**: extend completed videos with a one-click **Extend** button or the Generate/Extend toggle in the Inspector. Sends the target clip as `previous_video` while keeping additional videos in `reference_videos`, with a clear **Extend Mode** banner and **Extend Source** / **Ref** badges in the Composer.
- **Accurate Pre-Run Cost Estimation**: shared cost estimator across Composer and Inspector accounting for output and input video durations, Extend mode, image count clamped to model capabilities, segment video frames and multi-image counts, voice audio durations, reasoning/mixed token estimates, and prompt refinement add-ons.
- **Media Duration Probing**: zero-dependency ISO BMFF (`mp4`/`mov`/`m4v`/`m4a`, `moov`/`mvhd` v0 & v1) and `wav` duration probing when importing or saving video/audio assets so cost estimates reflect actual media lengths.

## Bug Fixes & Security

- **API & streaming**: clamped `Retry-After` headers to 120s, skipped 429 retries for non-replayable `ReadableStream` bodies, checked abort signal before `beforeRequest`, preserved `MetaApiError` `cause`, added streaming header timeouts and per-chunk SSE newline normalization, fixed `segmentApi` multi-prompt handling, and hardened `RealtimeVoiceManager` WebSocket lifecycle and error handling.
- **Storage & security**: added `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox` headers in the asset protocol, added Windows transient retry in `atomicJson`, fixed `usageLedger` monthly totals past `MAX_GLOBAL_ENTRIES`, tightened `file:` navigation checks and CSP `connect-src`, supported Windows case-only asset renames, serialized `secretVault` writes with `withFileLock`, and expanded secret redaction keys.
- **Runs & state**: fixed realtime run metadata registration race conditions, kept `activeControllers` cleanup in `finally`, added `cancelRun` in `useAppStore`, guarded async refreshes and stream events against stale project/run updates, and moved IPC event subscriptions into `subscribeEvents()`.
- **UI & accessibility**: added `renameHandledRef` Escape/Enter vs blur guards across Image, Video, Segment, and Mixed chat inputs, added lightbox/modal Escape handlers, keyboard accessibility on asset/image cards, `aria-label`/`role="dialog"` attributes, WCAG AA `--text-muted` contrast updates, `UsageDrawer` edit protection, and `VideoStudio` cancel button + memoized run lookup.
