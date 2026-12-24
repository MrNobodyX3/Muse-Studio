## Downloads (Windows)

- **`Muse.Studio.Setup.1.0.2.exe`** *(Recommended)* — Full Windows installer with Start Menu/Desktop shortcuts and a clean uninstaller. Works seamlessly with the in-app **Update** button.
- **`Muse.Studio.1.0.2.exe`** — Portable version. No installation required; just download and run from any folder.
- `Muse.Studio.Setup.1.0.2.exe.blockmap` and `latest.yml` are internal metadata files used for automatic updates — no need to download them manually.

## New Features

- **Feed layouts**: switch the center generation feed between **List**, **Gallery** (uniform grid) and **Mosaic** (aspect-ratio masonry) from the top-left corner of the feed.
- **Collapsible details**: prompt and metadata on output cards are hidden by default for a smaller footprint; expand with the Details toggle.
- **Rename generated files**: inline rename for assets in the sidebar and on output cards.
- **Output Naming**: set a custom base name in the Inspector, optionally with `{iteration_count}`. The counter auto-increments on each run and a live filename preview is shown.

## Bug Fixes

- Fixed `unknown parameter aspect_ratio` on image generation and editing (`/v1/images/generations`, `/v1/images/edits`): aspect ratio is now mapped to `size`, and the default `quality: auto` is no longer sent.
- Fixed the center generation feed not scrolling.
- Fixed text fields losing keyboard focus after deleting an asset on Windows, by replacing the native confirm dialog with an in-app confirmation modal.
