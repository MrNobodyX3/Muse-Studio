## Downloads (Windows)

- **`Muse.Studio.Setup.1.0.1.exe`** *(Recommended)* — Full Windows installer with Start Menu/Desktop shortcuts and a clean uninstaller. Works seamlessly with the in-app **Update** button.
- **`Muse.Studio.1.0.1.exe`** — Portable version. No installation required; just download and run from any folder.
- `Muse.Studio.Setup.1.0.1.exe.blockmap` and `latest.yml` are internal metadata files used for automatic updates — no need to download them manually.

## What's New in v1.0.1

### Prompting & references
- **Prompt with reasoning model**: in Image, Video and Segment studios, optionally run a reasoning model (e.g. Muse Wonder / Spark) first to turn your prompt into a clean, prompt-only input tailored to the target model. Reasoning usage and cost are tracked and included in the estimate.
- **`@filename` mentions**: type `@` in the prompt to autocomplete project assets; mentioned assets are attached automatically.

### Model-aware UI
- Parameters now adapt to the selected model (e.g. Muse Video vs. Muse Image 1.0), and values are clamped to what the model supports.
- Info hover tooltips on every parameter.
- Models are strictly scoped to their studio tab, and each studio has its own accent color.
- Larger UI scale and larger, higher-contrast price estimates.
- Outputs automatically save to the folder matching the selected model (e.g. `video/`), with an optional override.

### Updates
- The Update button now has a dropdown with a **View Release Notes** option.

### API fixes
- **Video**: `/v1/videos` now sends valid JSON using `ratio` and `reference_images` / `reference_videos` / `reference_audios` object arrays (fixes "invalid JSON request body" errors).
- **Image edits**: `/v1/images/edits` sends JSON `images: [{ image_url }]`.
- **Segmentation (SAM 3.1)**: sends a plain noun phrase with the image/video input; points/boxes use a JSON descriptor.
- Fixed Reasoning tab occasionally showing Video parameters from a stale model selection.
- Added unit tests covering all adapter payloads.
