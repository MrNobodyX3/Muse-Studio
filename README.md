# Muse Studio

**Local-first desktop studio for the Meta Model API (`api.meta.ai`).**

Muse Studio is an Electron + React desktop application for working across Meta's reasoning, image, video, voice, and segmentation models in a unified, project-oriented workspace—complete with local asset management, live cost telemetry, customizable internal prompts, and DPAPI-encrypted API key storage.

---

## Screenshots

### Mixed Studio — Conversational Orchestration & Media Generation
Chat with **Muse Spark 1.3** in Mixed mode to plan, refine prompts, and generate media inline (`muse-image-2.0`, `muse-video-2.0`, segmentation, and voice) with per-turn token/cost telemetry and full parameter controls in the Inspector.

![Muse Studio Mixed Mode](docs/images/mixed-studio.jpg)

### Video Studio — Generation, Extension & Project Asset Tree
Generate and extend 4–30s 720p MP4 clips with native synchronized audio using **Muse Video 2.0**, browse outputs in List, Gallery, or Mosaic views, and manage project references and outputs directly on disk.

![Muse Studio Video Mode](docs/images/video-studio.jpg)

### Asset Preview & One-Click Input Reuse
Inspect any reference or generated asset in a dedicated preview modal and attach it directly to your next prompt with **+ Use as Input**.

![Muse Studio Asset Preview](docs/images/asset-preview.jpg)

---

## Key Features

- **Six Dedicated Studio Modes**:
  - **Mixed**: Multi-turn reasoning with `muse-spark-1.3` / `muse-wonder-1.0` that triggers inline image, video, segmentation, and voice generation cards.
  - **Reasoning**: Direct access to Meta's reasoning and coding models (`muse-wonder-1.0`, `muse-spark-1.3`, etc.) with configurable reasoning effort (`minimal` to `max`), temperature, and token limits.
  - **Image**: Image generation and editing (`muse-image-2.0`) with reference input support and optional reasoning-model prompt refinement.
  - **Video**: 720p video generation and extension (`muse-video-2.0`) with native audio, aspect ratio controls (`16:9`, `9:16`, `1:1`), and duration sliders.
  - **Voice**: Audio transcription and voice workflows (`muse-voice-transcribe-1.0`).
  - **Segment**: Visual segmentation with **SAM 3.1** (`sam-3.1`).
- **Local-First Project Workspace**: Every project organizes `references/` and `outputs/` (`audio`, `images`, `segmentation`, `text`, `video`) locally, with configurable output base names and iteration counters.
- **Customizable Internal Prompts**: View, edit, and reset the per-modality reasoning prompts (`Prompts` in the top bar) with syntax-highlighted `{user_prompt}` and `{reference_material}` placeholders. Custom edits are stored separately so app updates never overwrite them.
- **Live Cost & Budget Tracking**: Real-time cost estimation before running, per-message/per-run cost badges, and project/session budget tracking in the top bar.
- **Secure API Key Storage**: API keys are encrypted locally using Windows DPAPI (`safeStorage`) and never written in plaintext.
- **Windows Installer & Auto-Updates**: Built with `electron-builder` (NSIS installer & portable `.exe`) with GitHub Releases integration.

---

## Tech Stack

- **Desktop & Build**: Electron 36, `electron-vite`, `electron-builder`
- **Frontend**: React 19, TypeScript 5.8, Tailwind CSS 4, Zustand, Lucide Icons
- **Validation & Testing**: Zod, Vitest

---

## Getting Started

### Prerequisites

- **Node.js** (v20+ recommended) & **npm**
- A **Meta Model API** key from [dev.meta.ai](https://dev.meta.ai)

### Development

```bash
# Install dependencies
npm install

# Start the Electron app in development mode
npm run dev
```

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run `electron-vite dev` with hot reload |
| `npm run typecheck` | Type-check both Node (`main`/`preload`) and Web (`renderer`) TypeScript configs |
| `npm test` | Run unit tests with Vitest |
| `npm run build` | Build production bundles into `out/` |
| `npm run dist:win` | Build and package Windows NSIS installer and portable executable into `dist/` |

---

## Project Structure

```text
src/
├── main/           # Electron main process (API clients, IPC, project/asset manager, secret vault, updater)
├── preload/        # Context-isolated preload bridge
├── renderer/       # React UI (studio views, inspector, project sidebar, prompt editor)
└── shared/         # Shared types, IPC schemas, model catalog, pricing, and internal prompt defaults
docs/               # Architecture, spec, API research, and README screenshots
tests/              # Vitest test suite
```

---

## Releases

Pre-built Windows installers (`Muse.Studio.Setup.<version>.exe`) and portable binaries (`Muse.Studio.<version>.exe`) are published on the [GitHub Releases](https://github.com/MrNobodyX3/Muse-Studio/releases) page. See [RELEASE_NOTES.md](RELEASE_NOTES.md) for details on the latest release.
