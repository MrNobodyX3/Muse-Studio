# Muse Studio — Modular Build Plan (`docs/BUILD_PLAN.md`)

> Designed for **parallel multi-agent implementation** with **zero overlapping file ownership**.
> Package manager: `npm` (Node `22.14.0`). Zero native addons.

---

## Phase 0 — Foundation & Shared Contracts (Single Owner: `@builder-foundation`)

Must land first so all parallel tracks compile against identical types, Zod schemas, and build config.

**Owned files:**
- `package.json` (scripts: `dev`, `typecheck`, `test`, `build`, `dist:win`; dependencies: `react`, `react-dom`, `zustand`, `zod`, `lucide-react`, `react-markdown`, `remark-gfm`; devDependencies: `electron`, `electron-vite`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `typescript`, `@types/react`, `@types/react-dom`, `@types/node`, `vitest`, `electron-builder`)
- `electron.vite.config.ts`
- `tsconfig.json`, `tsconfig.node.json`, `tsconfig.web.json`
- `.gitignore`
- `src/shared/types.ts` (`ApiKeyStatus`, `ProjectSummary`, `AssetRef`, `UsageLedgerEntry`, `UsageSummary`, `ModelInfo`, `RunRequest`, `RunRecord`, `RunStreamEvent`, `AppSettings`, `IpcResult<T>`)
- `src/shared/ipcSchemas.ts` (Zod schemas for every IPC channel request/response)
- `src/shared/modelCatalog.ts` (Built-in Meta Muse model metadata + pricing table from `docs/META_API_RESEARCH.md`)
- `src/shared/ipcChannels.ts` (Typed channel name constants & `MuseApi` interface for `window.muse`)

**Done when:** `npm install` succeeds and `npm run typecheck` passes on `src/shared/*`.

---

## Phase 1 — Parallel Implementation Tracks (Zero File Overlap)

Once Phase 0 is complete, Tracks A–E can execute **concurrently**.

### Track A — Main Process: Security, Storage & Workspace (`@builder-storage`)
**Owned files (exclusive):**
- `src/main/security/redact.ts` (secret redaction regexes for logs/errors)
- `src/main/security/secretVault.ts` (DPAPI `safeStorage`, atomic `meta-api-key.bin`, `getStatus`, `replaceKey`, `clearKey`, `withApiKey`)
- `src/main/storage/atomicJson.ts` (per-path async mutex queue + `.tmp` rename)
- `src/main/storage/settingsStore.ts` (`%APPDATA%/MuseStudio/settings.json`)
- `src/main/storage/usageLedger.ts` (per-project `.muse/ledger.json` + global `usage-global.json` rollups + `usage:updated` emitter)
- `src/main/workspace/pathGuard.ts` (`resolveSafeProjectPath`, Windows reserved-name & traversal checks)
- `src/main/workspace/projectManager.ts` (open/create project, `.muse/project.json`, recent projects)
- `src/main/workspace/assetManager.ts` (`references/` import + sha256 dedup, text notes, `outputs/<subfolder>/` save, subfolder CRUD, `promoteOutputToReference`, `.muse/assets.json`)
- `src/main/protocol/assetProtocol.ts` (`muse-asset://<projectId>/<assetId>` privileged scheme & streaming handler)

### Track B — Main Process: Meta API Client, Pricing & Run Orchestrator (`@builder-api`)
**Owned files (exclusive):**
- `src/main/pricing/costCalculator.ts` (computes USD cost from `usage` + `modelCatalog` for tokens, reasoning tokens, images, video seconds, audio duration, SAM images/frames)
- `src/main/api/httpClient.ts` (`fetch` wrapper with `withApiKey`, HTTP 429 `Retry-After` + jittered exponential backoff, `AbortController`, secret redaction)
- `src/main/api/modelsApi.ts` (`GET /v1/status`, `GET /v1/models` merged with `modelCatalog`)
- `src/main/api/reasoningApi.ts` (`POST /v1/chat/completions` & `POST /v1/responses` SSE parser with `reasoning_content` + multimodal asset encoding)
- `src/main/api/mediaApi.ts` (`POST /v1/images/generations`, `POST /v1/images/edits`, async `POST/GET /v1/videos` + `/content` download)
- `src/main/api/voiceApi.ts` (`POST /v1/asr/transcribe` multipart + `WSS /v1/asr/realtime` & `WSS /v1/voice/realtime` session manager)
- `src/main/api/segmentApi.ts` (`sam-3.1` via `POST /v1/responses`)
- `src/main/runs/runOrchestrator.ts` (dispatches `RunRequest` by modality, streams `RunStreamEvent`, saves outputs via `assetManager`, records `UsageLedgerEntry` via `usageLedger`, manages cancellation)

### Track C — Electron Main Entry, Preload & IPC Wiring (`@builder-ipc`)
**Owned files (exclusive):**
- `src/main/index.ts` (app lifecycle, `BrowserWindow` with hardened `webPreferences`, CSP headers, navigation/popup lockdown, registers `assetProtocol` + IPC handlers)
- `src/main/ipc/registerIpc.ts` (wires all `auth:*`, `projects:*`, `assets:*`, `models:*`, `runs:*`, `usage:*`, `settings:*` handlers with `senderFrame` check + Zod validation)
- `src/preload/index.ts` (`contextBridge.exposeInMainWorld('muse', ...)` implementing `MuseApi` from `src/shared/ipcChannels.ts`)
- `src/preload/index.d.ts` (global `Window.muse` declaration)

### Track D — Renderer Shell, Theme, Store, TopBar, Auth & Usage (`@builder-shell`)
**Owned files (exclusive):**
- `src/renderer/index.html`
- `src/renderer/src/main.tsx`
- `src/renderer/src/App.tsx` (3-pane shell composition + keyboard shortcuts)
- `src/renderer/src/styles/theme.css` (`@import "tailwindcss";` + `@theme` Meta Astryx dark/light CSS variables + `tabular-nums`)
- `src/renderer/src/store/useAppStore.ts` (Zustand store subscribed to `window.muse` push events: `usage:updated`, `runs:streamEvent`, `assets:updated`, `projects:changed`)
- `src/renderer/src/components/layout/TopBar.tsx` (brand, project switcher, studio tabs, top-corner Usage Pill, API Key Pill, theme toggle)
- `src/renderer/src/components/auth/ApiKeyModal.tsx` (strict write-only password input, no reveal/prefill, Replace/Remove/Test Connection)
- `src/renderer/src/components/usage/UsagePill.tsx` (always-visible top-corner cost & usage indicator)
- `src/renderer/src/components/usage/UsageDrawer.tsx` (per-model breakdown + ledger history table)
- `src/renderer/src/components/projects/ProjectSwitcher.tsx` (recent projects, open/create folder dialog, missing-folder recovery)

### Track E — Renderer Studios, Composer, Asset Browser & Inspector (`@builder-studios`)
**Owned files (exclusive):**
- `src/renderer/src/components/assets/SidebarAssets.tsx` (References list + drag-drop + text note modal; Outputs subfolder tree + `+ New Subfolder`; `Use as Input` / `Save to References` / `Reveal` actions)
- `src/renderer/src/components/workspace/Composer.tsx` (unified input chips bar for references & prior outputs, output subfolder picker, prompt input, Run/Cancel)
- `src/renderer/src/components/inspector/InspectorPanel.tsx` (grouped model picker + sync button, dynamic parameter controls per modality, live run telemetry)
- `src/renderer/src/components/studios/ReasoningStudio.tsx` (streaming markdown thread, collapsible reasoning drawer, output cards with `Use as Input`)
- `src/renderer/src/components/studios/ImageStudio.tsx` (generate/edit gallery, lightbox, `Use as Input` for iterative edits)
- `src/renderer/src/components/studios/VideoStudio.tsx` (async job progress card, inline MP4 player via `muse-asset://`, `Use as Input`)
- `src/renderer/src/components/studios/VoiceStudio.tsx` (batch audio upload/transcript viewer + realtime ASR/Voice controls)
- `src/renderer/src/components/studios/SegmentStudio.tsx` (`sam-3.1` image/video canvas with text/point/box prompts and mask/bbox overlay)

---

## Phase 2 — Verification & Testing (`@verifier`)

**Owned files (exclusive):**
- `tests/pathGuard.test.ts` (traversal, Windows reserved names, valid subpaths)
- `tests/costCalculator.test.ts` (token, cached, reasoning, image, video, audio, SAM cost math)
- `tests/secretVault.test.ts` (mocked `safeStorage` zero-read guarantee, redaction, corrupted blob handling)
- `tests/usageLedger.test.ts` (atomic writes, per-project + global rollup consistency)

**Verification Checklist:**
1. `npm run typecheck` passes with 0 errors across `main`, `preload`, `renderer`, and `shared`.
2. `npm run test` passes all unit tests.
3. `npm run build` produces clean `out/main`, `out/preload`, and `out/renderer` bundles.
4. Security audit: verify `grep` finds zero references to raw API key in `src/renderer/` or `src/preload/`, and `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` in `src/main/index.ts`.
