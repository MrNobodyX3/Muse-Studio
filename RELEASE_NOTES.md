**1.1.5** adds inline prompt reference pills, cached video thumbnails across the app, prompt recovery & video extend improvements, major performance optimizations, and Meta Model API alignment updates.

## Downloads (Windows)

- **`Muse.Studio.Setup.1.1.5.exe`** *(Recommended)* — Full Windows installer with Start Menu/Desktop shortcuts and a clean uninstaller. Works seamlessly with the in-app **Update** button.
- **`Muse.Studio.1.1.5.exe`** — Portable version. No installation required; just download and run from any folder.
- `Muse.Studio.Setup.1.1.5.exe.blockmap` and `latest.yml` are internal metadata files used for automatic updates — no need to download them manually.

## What's New in 1.1.5

- **Inline Prompt Reference Pills**: Video Studio's prompt editor now renders `@ImageN`, `@VideoN`, and `@AudioN` tags inline as rich pills with thumbnail, filename, subtle tag badge, and a one-click `X` remove button (automatically renumbering remaining tags and preserving native undo/redo).
- **Video Thumbnails Across the App**: Added cached, concurrency-limited, lazy-loaded video frame thumbnails in the left file browser (with a subtle play badge), composer chips, `@mention` dropdown, inline prompt pills, and Mixed Studio pickers/bubbles.
- **Prompt Recovery & Video Extend**: Persisted original/enhanced prompts with **Reuse Prompt** recovery and improved the video extend workflow.
- **Performance Optimizations**: Added in-memory caching for `AssetManager` and `UsageLedger`, streaming SHA-256 hashing on file imports, parallelized media encoding, memoized streaming Markdown feeds, and code-split renderer bundles.
- **Meta Model API Alignment**: Removed the unsupported `quality` control on `muse-image-2.0`, enforced the 5-clip `reference_audios` limit before reading files, added `listVideoJobs()` (`GET /v1/videos`), and updated `docs/META_API_RESEARCH.md`.
