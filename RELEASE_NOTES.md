**1.1.4** aligns `@` input references and positional media tags (`@Image1`, `@Video1`, `@Audio1`) with the Meta Video API (`POST /v1/videos`).

## Downloads (Windows)

- **`Muse.Studio.Setup.1.1.4.exe`** *(Recommended)* — Full Windows installer with Start Menu/Desktop shortcuts and a clean uninstaller. Works seamlessly with the in-app **Update** button.
- **`Muse.Studio.1.1.4.exe`** — Portable version. No installation required; just download and run from any folder.
- `Muse.Studio.Setup.1.1.4.exe.blockmap` and `latest.yml` are internal metadata files used for automatic updates — no need to download them manually.

## What's New in 1.1.4

- **Positional Video Reference Tags (`@Image1`, `@Video1`, `@Audio1`)**: Attached input chips in **Video Studio** now display their clickable positional reference tag (excluding the `previous_video` extend source), and selecting an asset via `@` in the composer inserts the exact positional tag expected by `muse-video-2.0`.
- **Clean `@` Mentions Across Studios**: Selecting an asset via `@` in **Image**, **Reasoning**, **Segment**, **Voice**, and **Mixed** modes attaches the asset without leaving raw `@filename` text in the prompt, while `createVideoJob` automatically translates any remaining `@filename` mentions to `@ImageN` / `@VideoN` / `@AudioN`.
