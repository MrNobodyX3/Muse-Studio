# Muse Studio — System Architecture (`docs/ARCHITECTURE.md`)

> Synthesized from `docs/META_API_RESEARCH.md` and `docs/STACK_AND_SECURITY.md`.
> Target workspace: `c:\Users\Swanson\Documents\Muse` (Windows 11 x64, Node `v22.14.0`, `npm 10.9.2`, zero native addons).

---

## 1. High-Level Architecture

Muse Studio is a local-first **Electron + `electron-vite` + React 19 + TypeScript + Tailwind CSS v4** desktop application for `dev.meta.ai` (Meta Model API at `https://api.meta.ai/v1`).

All privileged operations—DPAPI key decryption, outbound HTTPS/WSS calls to `api.meta.ai`, local project filesystem I/O, usage/cost ledger persistence, and safe media streaming—execute strictly in the **Main Process**. The **Renderer Process** is a sandboxed Chromium UI that communicates exclusively through a typed, Zod-validated `contextBridge` API (`window.muse`).

```mermaid
flowchart LR
  subgraph Renderer["Renderer Process (Sandboxed Chromium / React 19)"]
    UI["3-Pane Studio UI\n(TopBar + Usage Pill, Sidebar, Canvas, Inspector)"]
    Store["Zustand Store\n(Project, Assets, Runs, Usage, KeyStatus)"]
    UI <--> Store
  end

  subgraph Preload["Preload Script (contextBridge)"]
    Bridge["window.muse\nTyped invoke() + onEvent()"]
  end

  subgraph Main["Main Process (Node 22 + Electron)"]
    IPC["IPC Router + Zod Validators"]
    Vault["SecretVault\n(DPAPI safeStorage)"]
    Workspace["WorkspaceManager\n(Path Guard + Atomic JSON)"]
    Ledger["UsageLedger\n(Per-Project + Global)"]
    MetaAPI["MetaApiClient\n(HTTPS SSE + WSS + 429 Backoff)"]
    Proto["muse-asset:// Protocol Handler"]
  end

  subgraph LocalDisk["Local Windows Disk"]
    UserData["%APPDATA%/MuseStudio/\nsecrets/meta-api-key.bin\nsettings.json\nusage-global.json"]
    ProjectDir["<UserProjectFolder>/\n.muse/{project,ledger,assets}.json\nreferences/\noutputs/<subfolder>/"]
  end

  subgraph Cloud["Meta Model API"]
    API["https://api.meta.ai/v1\nwss://api.meta.ai/v1"]
  end

  Store <--> Bridge
  Bridge <--> IPC
  IPC --> Vault
  IPC --> Workspace
  IPC --> Ledger
  IPC --> MetaAPI
  Vault <--> UserData
  Workspace <--> ProjectDir
  Ledger <--> UserData
  Ledger <--> ProjectDir
  Proto --> ProjectDir
  UI -. "<img>/<video>/<audio> muse-asset://" .-> Proto
  MetaAPI <--> API
  MetaAPI -. "withApiKey()" .-> Vault
```

---

## 2. Technology Stack & Constraints

- **Runtime & Package Manager:** Node `22.14.0`, `npm 10.9.2` (`package-lock.json`). No `pnpm`/`yarn`, no Python, no MSVC/C++ build tools—**zero native addons** (`node-gyp` forbidden).
- **Desktop & Build:** `electron` (3x.x), `electron-vite`, `vite`, `electron-builder` (Windows NSIS/portable).
- **UI & Validation:** `react` 19, `react-dom` 19, `typescript` 5, `tailwindcss` v4 + `@tailwindcss/vite`, `lucide-react`, `zustand`, `zod`, `react-markdown` + `remark-gfm`.
- **Testing:** `vitest` (pure TS unit & integration tests).
- **Networking:** Built-in Node 22 `fetch`, `AbortController`, `ReadableStream` (SSE), and `WebSocket` (for `/v1/asr/realtime` and `/v1/voice/realtime`).

---

## 3. Security & Hidden API Key Model

### 3.1 Write-Only Secret Vault (`src/main/security/secretVault.ts`)
- **Storage location:** `%APPDATA%\MuseStudio\secrets\meta-api-key.bin` (outside every user project folder).
- **Encryption:** Electron `safeStorage` (Windows DPAPI, user-logon-bound). Always called after `app.whenReady()`. Fail-closed if `safeStorage.isEncryptionAvailable()` is `false` (never falls back to plaintext).
- **Atomic writes:** Write to `meta-api-key.bin.tmp` then `fs.rename` over `meta-api-key.bin`.
- **Zero-Read Guarantee:**
  - The renderer **never** receives the raw key, a masked preview (e.g., `LLM_...1234`), or the key length.
  - `SecretVault` exposes only `getStatus()`, `replaceKey(newKey)`, `clearKey()`, and an internal main-process-only `withApiKey<T>(fn: (key: string) => Promise<T>)` helper.
  - All error messages and logs pass through `redactSecrets(text)` to strip `Bearer ...`, `LLM_...`, and `x-api-key` values.

### 3.2 BrowserWindow & IPC Hardening
- `webPreferences`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `allowRunningInsecureContent: false`.
- **CSP:** Enforced via `session.defaultSession.webRequest.onHeadersReceived`:
  - `default-src 'self'`, `img-src 'self' data: muse-asset:`, `media-src 'self' muse-asset:`, `connect-src 'self'` (plus Vite dev server in dev mode only).
- **Navigation lock:** `setWindowOpenHandler(() => ({ action: 'deny' }))`; block unexpected `will-navigate`; external links open via `shell.openExternal` only for `https:` URLs.
- **IPC validation:** Every `ipcMain.handle` validates `event.senderFrame` and parses input payloads with `zod` before touching disk or network.

---

## 4. Storage & Project Workspace Layout

### 4.1 App-Global Data (`app.getPath('userData')`)
```text
%APPDATA%\MuseStudio\
├── secrets\
│   └── meta-api-key.bin        # DPAPI-encrypted API key
├── settings.json               # Theme, recentProjects[], activeProjectId, defaultModelId
└── usage-global.json           # Global USD spend, token/media totals, per-project rollups
```

### 4.2 Per-Project Local Folder (`<UserSelectedProjectFolder>`)
```text
<UserSelectedProjectFolder>\
├── .muse\
│   ├── project.json            # { id, name, createdAt, updatedAt, defaultSubfolder, defaultModelId }
│   ├── ledger.json             # Append-only UsageLedgerEntry[] (authoritative per-project history)
│   └── assets.json             # AssetRef[] index for references and outputs (with lineage)
├── references\                 # Imported files & saved text snippets
│   └── <sanitized>-<shortid>.<ext>
└── outputs\
    ├── text\                   # Default subfolder for reasoning/chat outputs (.md / .json)
    ├── images\                 # Default subfolder for Muse Image outputs (.png / .webp)
    ├── video\                  # Default subfolder for Muse Video outputs (.mp4)
    ├── audio\                  # Default subfolder for Voice/ASR outputs (.wav / .txt)
    ├── segmentation\           # Default subfolder for SAM 3.1 masks/JSON
    └── <custom-subfolder>\     # User-defined subfolders
```

### 4.3 Path Containment & Concurrency Safety
- **`resolveSafeProjectPath(projectRoot, relativePath)`:** Resolves via `path.resolve` and verifies the target stays strictly within `projectRoot` (blocks `..`, drive-letter escapes, reserved Windows names like `CON`/`NUL`, and invalid characters `<>:"/\|?*`).
- **Atomic Queued JSON Store (`src/main/storage/atomicJson.ts`):** Per-path async mutex queue + write-to-`.tmp` + `fs.rename` so concurrent runs never corrupt `ledger.json`, `assets.json`, or `usage-global.json`.

### 4.4 Safe Media Protocol (`muse-asset://`)
- Registered via `protocol.registerSchemesAsPrivileged` before `app.whenReady()` and `protocol.handle('muse-asset', ...)` after.
- URL format: `muse-asset://<projectId>/<assetId>`.
- Resolves `(projectId, assetId)` against the active project's `.muse/assets.json`, enforces `resolveSafeProjectPath`, and streams bytes with accurate `Content-Type`.

---

## 5. Meta Model API Integration Layer

Base URL: `https://api.meta.ai/v1` (WSS: `wss://api.meta.ai/v1`).

| Capability | Models | Endpoint(s) | Main-Process Handling |
| :--- | :--- | :--- | :--- |
| **Health & Discovery** | Live catalog | `GET /v1/status`, `GET /v1/models` | Merges live models with built-in catalog metadata & pricing. |
| **Reasoning & Multimodal** | `muse-wonder-1.0`, `muse-spark-1.3/1.2/1.1`, `muse-ember-1.1/1.0` | `POST /v1/chat/completions`, `POST /v1/responses` | SSE streaming (`runs:streamEvent`), `reasoning_effort` (`minimal`..`max`), collapsible `reasoning_content`, multimodal attachments via base64/file IDs. |
| **Image Gen & Edit** | `muse-image-2.0`, `muse-image-1.0` | `POST /v1/images/generations`, `POST /v1/images/edits` | Supports up to 10 input images (references or prior outputs); saves returned images to `outputs/<subfolder>/`. |
| **Video Generation** | `muse-video-2.0` | `POST /v1/videos`, `GET /v1/videos/{id}`, `GET /v1/videos/{id}/content` | Async job creation + polling loop with progress events → downloads MP4 with audio to `outputs/<subfolder>/`. |
| **Voice & ASR** | `muse-voice-transcribe-1.0`, `muse-realtime-voice-1.0` | `POST /v1/asr/transcribe`, `WSS /v1/asr/realtime`, `WSS /v1/voice/realtime` | Multipart batch upload (WAV/Opus ≤10m/32MB) + WebSocket session manager with handshake-frame auth. |
| **Segmentation** | `sam-3.1` | `POST /v1/responses` | Sends image/video + text/box/point prompts; saves mask/bbox JSON + overlay metadata to `outputs/<subfolder>/`. |
| **Files** | Any multimodal | `POST/GET/DELETE /v1/files` | Uploads large local assets when needed and caches `file_id` mappings per session. |

- **Rate-Limit Backoff:** On HTTP `429`, honor `Retry-After` header if present, else exponential backoff with jitter starting at `500ms`. Surface retry state to the UI via `runs:streamEvent`.

---

## 6. IPC Channel Contract (`window.muse`)

All invoke channels return `{ ok: true, data }` or `{ ok: false, error: { code, message } }` (with secrets redacted).

| Domain | Invoke Channels | Push Events (`main -> renderer`) |
| :--- | :--- | :--- |
| `auth` | `auth:getKeyStatus`, `auth:replaceKey`, `auth:clearKey`, `auth:testConnection` | — |
| `projects` | `projects:listRecent`, `projects:openDialog`, `projects:open`, `projects:create`, `projects:close`, `projects:revealFolder`, `projects:removeRecent` | `projects:changed` |
| `assets` | `assets:list`, `assets:importDialog`, `assets:importPaths`, `assets:addTextReference`, `assets:promoteOutputToReference`, `assets:listSubfolders`, `assets:createSubfolder`, `assets:reveal`, `assets:delete`, `assets:readText` | `assets:updated` |
| `models` | `models:list`, `models:sync`, `models:getStatus` | — |
| `runs` | `runs:execute`, `runs:cancel`, `runs:list`, `runs:get`, `runs:realtimeStart`, `runs:realtimeSend`, `runs:realtimeStop` | `runs:streamEvent` |
| `usage` | `usage:getSummary`, `usage:listEntries` | `usage:updated` |
| `settings` | `settings:get`, `settings:update` | — |
