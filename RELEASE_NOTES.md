In **1.1.1**, I've opened up Muse Studio's internal prompts so they're no longer hidden away—you can now inspect, customize, and save the exact reasoning-model instructions used for **Image**, **Video**, **Segment**, **Voice**, and **Mixed Studio** directly from the app. Each media type has its own dedicated prompt with clear, plain-text guidance and inline highlighting for `{user_prompt}` and `{reference_material}`, and your custom edits are stored safely on their own so future updates never overwrite them (while uncustomized prompts stay up to date automatically, with an easy reset whenever you want to return to the latest default).

## Downloads (Windows)

- **`Muse.Studio.Setup.1.1.1.exe`** *(Recommended)* — Full Windows installer with Start Menu/Desktop shortcuts and a clean uninstaller. Works seamlessly with the in-app **Update** button.
- **`Muse.Studio.1.1.1.exe`** — Portable version. No installation required; just download and run from any folder.
- `Muse.Studio.Setup.1.1.1.exe.blockmap` and `latest.yml` are internal metadata files used for automatic updates — no need to download them manually.

## What's New in 1.1.1

- **Customizable Per-Studio Internal Prompts**: View, edit, and save the internal system prompts used by reasoning/resonant models independently per modality (**Image**, **Video**, **Segment**, **Voice**, and **Mixed Studio**).
- **Safe Versioned Defaults & Reset**: Custom prompts are stored separately in user settings so future app updates never overwrite your edits, while uncustomized prompts automatically receive the latest built-in defaults. Includes an easy **Reset to Default** flow with a confirmation warning before discarding custom prompts.
- **Transparent Prompt Skeletons & Parameter Highlighting**: All modality and attachment rules are exposed directly as plain, editable text with inline caret-aligned highlighting for `{user_prompt}` and `{reference_material}`.
- **Mixed Studio Per-Modality Routing**: Mixed Studio (`mixed-spark`) is editable exclusively in the Mixed tab, and generation cards triggered by Mixed Studio (`image_*`, `video_*`, `segment`, `voice_transcribe`) automatically route through their respective modality's internal prompt.
- **Voice Studio Prompt Cleanup**: Enabled **Prompt with reasoning model** for Voice Studio to determine spoken/dialogue text while staying as close as possible to your original wording and fixing typos, grammar, and punctuation.
