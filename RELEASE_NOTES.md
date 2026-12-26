**1.1.2** focuses on everyday polish across the studios, sidebar, and update menu—keeping every studio feed anchored to the latest delivery, keeping Mixed Studio attachments and background generations reliable, and adding collapsible output folders and a visual README.

## Downloads (Windows)

- **`Muse.Studio.Setup.1.1.2.exe`** *(Recommended)* — Full Windows installer with Start Menu/Desktop shortcuts and a clean uninstaller. Works seamlessly with the in-app **Update** button.
- **`Muse.Studio.1.1.2.exe`** — Portable version. No installation required; just download and run from any folder.
- `Muse.Studio.Setup.1.1.2.exe.blockmap` and `latest.yml` are internal metadata files used for automatic updates — no need to download them manually.

## What's New in 1.1.2

- **Always-Latest Studio Feed Scrolling**: Added a shared auto-scroll hook so **Image**, **Video**, **Segment**, **Voice**, **Reasoning**, and **Mixed Studio** feeds stay scrolled to the latest delivery at the bottom while respecting manual scroll-up.
- **Mixed Studio Attachment & Background Generation Fixes**: Fixed input attachment display in Mixed Studio and kept background generations running reliably across state updates.
- **Collapsible Sidebar Output Folders**: Added expand/collapse toggles for output subfolders in the project sidebar so large projects stay tidy.
- **Top Bar Update Dropdown Fix**: Rendered the update button dropdown in a portal with dynamic positioning so it is no longer clipped by the top bar.
- **IPC, Path & Store Hardening**: Restricted `file:` IPC senders to the app's own `index.html`, validated `chatId` format and safe project paths for Mixed Chat storage, improved monthly usage offset calculation, and guarded async run/usage/realtime store updates against stale project switches.
- **Documentation**: Added a [README](README.md) with studio screenshots.
