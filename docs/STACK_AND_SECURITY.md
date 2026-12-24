# Stack, Security & Workspace Architecture (`docs/STACK_AND_SECURITY.md`)

> Prepared by `@app-researcher` for the Meta Muse (`dev.meta.ai`) Chromium desktop app in `c:\Users\Swanson\Documents\Muse`.
> This document is read-only research and architectural guidance—no application files have been created or modified.

---

## 1. Local Windows Environment Snapshot

Verified on this machine (read-only checks):

| Item | Status | Details |
| --- | --- | --- |
| **OS / Architecture** | Available | Windows 11 (`Microsoft Windows NT 10.0.26300.0`), 64-bit (`AMD64`) |
| **Disk Space (`C:`)** | Available | `180.70 GB` free / `772.30 GB` used |
| **Node.js** | Available | `v22.14.0` (`C:\Program Files\nodejs\node.exe`) |
| **npm / npx** | Available | `npm 10.9.2` (`npm.ps1` / `npx.ps1`) |
| **pnpm / yarn / bun** | Not installed | Use **`npm`** + `package-lock.json` as the zero-friction package manager |
| **Git** | Available | `git version 2.51.2.windows.1` |
| **Python (`python`, `python3`, `py`)** | Not usable | Only WindowsApps Store stubs; `py -0` reports no installed Pythons |
| **Rust / Cargo** | Available | `rustc 1.100.0` / `cargo 1.100.0` (not needed for Electron stack) |
| **Go** | Not installed | — |
| **.NET SDK** | Not installed | `dotnet.exe` present, no SDKs found |
| **C/C++ Build Tools (`cl`, `cmake`)** | Not on PATH | `vswhere.exe` exists, no VS products returned |
| **VS Code** | Available | `code.cmd` installed |
| **Electron Cache** | Cold | `%LOCALAPPDATA%\electron\Cache` not pre-populated (first `npm install` downloads Electron binary) |
| **Workspace** | Empty | `c:\Users\Swanson\Documents\Muse` currently has no files or `.git` |

### Key Environment Constraints
1. **Use `npm` (not `pnpm`/`yarn`).** `npm 10.9.2` with Node `22.14.0` LTS works out of the box with no extra global installs.
2. **Avoid native Node addons (`node-gyp` modules).** Because Python and C/C++ build tools are not installed, avoid packages like `keytar`, `better-sqlite3`, or native image libs. Everything needed by this app can be built with **pure JS/TS + Electron built-in APIs** (`safeStorage`, `dialog`, `protocol`, `shell`, `fs/promises`, `crypto`, Node 22 `fetch`).
3. **Global npm directory note:** `C:\Users\Swanson\AppData\Roaming\npm` does not exist yet—keep all tooling project-local (`devDependencies` + `npx`).

---

## 2. Recommended Chromium App Stack

### Core Stack Decision: **Electron + `electron-vite` + React + TypeScript + Tailwind CSS v4**

| Layer | Recommended Choice | Why |
| --- | --- | --- |
| **Desktop Shell** | `electron` (latest stable 3x.x) | Built-in Chromium, Node 22 runtime, Windows DPAPI via `safeStorage`, native folder picker, custom asset protocol, mature packaging. |
| **Build / Dev Tooling** | `electron-vite` + `vite` | First-class multi-process HMR (`main`, `preload`, `renderer`) with a single `electron.vite.config.ts`. |
| **UI Framework** | `react` + `react-dom` (19.x) + `typescript` (5.x) | Fast iteration, strict shared IPC types across `main` / `preload` / `renderer`. |
| **Styling** | `tailwindcss` v4 + `@tailwindcss/vite` | CSS-first `@import "tailwindcss";` in the `renderer` Vite block; ideal for matching `dev.meta.ai` design tokens cleanly via CSS custom properties (`@theme`). |
| **Icons** | `lucide-react` | Crisp, lightweight stroke icons matching modern AI developer consoles. |
| **Validation** | `zod` | Runtime validation for all IPC payloads, persisted JSON files (`project.json`, `ledger.json`, `usage-global.json`), and API responses. |
| **State Management** | `zustand` (optional, lightweight) | Simple renderer store synced from main-process IPC events (active project, usage badge totals, `hasKey` status, active runs). |
| **Markdown / Code Rendering** | `react-markdown` + `remark-gfm` (optional, if text outputs include markdown/code) | Pure JS, safe rendering without `dangerouslySetInnerHTML`. |
| **Tests** | `vitest` | Pure JS unit/integration tests for ledger math, path traversal guards, secret vault behavior, and API adapter parsing. |
| **Packaging (Windows)** | `electron-builder` (NSIS installer / portable target) | Pure-config Windows packaging; zero native rebuilds since there are no native addons. |

### Why Electron over Tauri?
- Although `rustc`/`cargo` is installed, Tauri requires WebView2 + Rust compilation + MSVC linker (`cl.exe`), and **`cl`/`cmake`/VS Build Tools are missing** on this machine.
- Electron gives a self-contained Chromium build (no WebView2 variance), instant `electron-vite` HMR, direct TypeScript in `main` for API calls + file I/O + DPAPI `safeStorage`, and zero native compilation.

### Recommended `electron.vite.config.ts` Pattern
```ts
import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react(), tailwindcss()]
  }
})
```

### Dependencies to **Avoid**
- `keytar` (native addon, deprecated/unmaintained) → use Electron `safeStorage`.
- `better-sqlite3` (native addon requiring `node-gyp` + Python + MSVC) → use atomic JSON ledgers in `main`.
- `axios` (unnecessary) → Node 22 / Electron main has built-in `fetch` + `AbortController` + streaming `ReadableStream`.
- `electron-store` if unnecessary → a small ~60-line typed atomic JSON store helper in `main` avoids ESM/CJS churn and supports project-scoped paths directly.

---

## 3. Secure Hidden API Key Storage on Windows

### Requirement
> Allow entering or replacing the API key; **never allow viewing, revealing, or editing** it once entered.

### Threat Model & Windows DPAPI Behavior
- Electron's `safeStorage` on Windows delegates to the **Windows Data Protection API (DPAPI)**, encrypting bytes with keys derived from the current Windows user's logon credentials.
- **Protects against:** Other Windows user accounts on the same machine, plaintext leakage in project folders, accidental git commits, renderer XSS, and DevTools inspection.
- **Does NOT protect against:** Malware or arbitrary code running under the **same Windows user session** (standard OS limitation of DPAPI).
- **Portability:** Encrypted blobs are user- and machine-bound. If decryption fails (e.g., Windows profile reset or copied blob), catch the error, report `status: 'corrupted'`, and prompt the user to replace the key.

### Where the Key Lives
- **Path:** `path.join(app.getPath('userData'), 'secrets', 'meta-api-key.bin')`
  - On Windows: `%APPDATA%\<AppName>\secrets\meta-api-key.bin`
- **NEVER** store the API key inside any user project folder, `localStorage`, `sessionStorage`, IndexedDB, renderer memory, environment files, or logs.
- **Write atomically:** write to `meta-api-key.bin.tmp`, then `fs.rename` over `meta-api-key.bin`.

### `safeStorage` API Usage Rules (Main Process Only)
1. Call `safeStorage` **only after `app.whenReady()`** (calling earlier returns `false`).
2. Prefer Electron's async APIs when available on the installed Electron version (`isAsyncEncryptionAvailable()`, `encryptStringAsync()`, `decryptStringAsync()`), or fall back cleanly to the sync APIs (`isEncryptionAvailable()`, `encryptString()`, `decryptString()`).
3. **Fail closed:** If OS encryption reports unavailable, refuse to save the key in plaintext and surface a clear error to the UI.
4. **Never log the key.** Redact `Authorization`, `x-api-key`, and key-like strings from all error messages, crash logs, and debug output.
5. **Single secret-vault module (`src/main/security/secretVault.ts`)** is the only file allowed to read or decrypt `meta-api-key.bin`. API clients ask it for a key at request time (or via a scoped `withApiKey(fn)` helper) so the plaintext string never leaves the main-process API layer.

### Strict IPC Boundary (Zero-Read Guarantee for Renderer)
The renderer **never** receives:
- the raw key,
- a masked/truncated preview (e.g., `sk-...1234`),
- the key length, or
- an error payload containing the key.

Expose **only** these minimal operations in `preload`:
```ts
// Returned status — never contains key material or length
export interface ApiKeyStatus {
  hasKey: boolean
  state: 'configured' | 'missing' | 'encryption_unavailable' | 'corrupted'
  updatedAt?: string // ISO timestamp of last replaceKey
}

// IPC methods exposed via contextBridge:
// auth:getKeyStatus -> (): Promise<ApiKeyStatus>
// auth:replaceKey   -> (newKey: string): Promise<ApiKeyStatus>
// auth:clearKey     -> (): Promise<ApiKeyStatus>
```
- **Validation in `main` (`auth:replaceKey`):** trim whitespace, reject empty/oversized strings (e.g., `< 8` or `> 4096` chars) or strings containing newlines/control chars. Return only `ApiKeyStatus`.
- **UI contract:**
  - Use `<input type="password" autoComplete="off" spellCheck={false} />` with **no** eye/reveal toggle.
  - Clear the local input state string immediately on submit (`setValue('')`), whether it succeeded or failed.
  - When `hasKey === true`, show only a status pill (e.g., `"API key configured"` + last updated timestamp) and a **"Replace Key"** action (opens blank write-only input) + optional **"Remove Key"** confirmation. Never prefill an input with existing key data.

### All API Calls Must Execute in the Main Process
- The **renderer** calls `ipcRenderer.invoke('runs:execute', request)` with model ID, prompt, parameters, and asset IDs.
- The **main process** attaches the `Authorization: Bearer <key>` (or provider-required header) and executes `fetch()` directly to `dev.meta.ai`.
- Benefits:
  - Raw API key **never** appears in Chromium DevTools → Network tab.
  - No browser CORS restrictions on API calls.
  - Clean `AbortController` cancellation for streaming/long generations.
  - Reliable byte-level usage/cost ledger recording before returning results to the UI.

### Electron Window & Preload Hardening Checklist
- `webPreferences`:
  - `contextIsolation: true`
  - `nodeIntegration: false`
  - `sandbox: true`
  - `webSecurity: true`
  - `allowRunningInsecureContent: false`
- Enforce strict **Content Security Policy (CSP)** via `session.defaultSession.webRequest.onHeadersReceived` (block inline scripts in production; allow `connect-src` only to self/local dev server and `img-src`/`media-src` to `'self' data: muse-asset:`).
- Lock down navigation & popups: `setWindowOpenHandler(() => ({ action: 'deny' }))` and block unexpected `will-navigate` origins; open external links only via `shell.openExternal` with `https:` allowlist.
- Verify `event.senderFrame` origin inside privileged IPC handlers.
- Explicitly wrap `contextBridge.exposeInMainWorld('muse', api)`—never expose raw `ipcRenderer`.

---

## 4. Project Workspace & Storage Architecture

### App-Global Storage (`app.getPath('userData')`)
Lives outside user projects so switching/moving/deleting a project never loses the key or global spend history:

```text
%APPDATA%\<AppName>\
├── secrets/
│   └── meta-api-key.bin        # DPAPI-encrypted API key (main-process only)
├── settings.json               # Non-secret UI prefs, recent projects, active projectId, default model
└── usage-global.json           # Global aggregated cost & token/unit totals + per-project rollups
```

- **`usage-global.json`** guarantees the **always-visible top-corner usage & cost indicator** works immediately on launch (even before a project is selected) and preserves historical spend even if a project folder is moved or deleted.

### Per-Project Folder Layout (User-Selected Local Directory)
When the user creates or opens a project via `dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })`, the app initializes (non-destructively, if missing) the following structure:

```text
<UserSelectedProjectFolder>/
├── .muse/
│   ├── project.json            # Project ID (UUID), display name, createdAt, updatedAt, default settings
│   ├── ledger.json             # Append-only run/cost ledger (authoritative per-project usage records)
│   └── assets.json             # Metadata index for references & outputs (fast UI loading, lineage graph)
├── references/                 # User-provided reference files (images, text, documents, audio, etc.)
│   └── <sanitized>-<shortid>.<ext>
└── outputs/
    ├── <subfolder>/            # Organized by category, workflow, or user-chosen subfolder (e.g., images/, text/, chat/, runs/)
    │   ├── <timestamp>-<shortid>.<ext>
    │   └── <timestamp>-<shortid>.meta.json   # Optional lightweight sidecar for portability
    └── ...
```

### Selecting & Managing Project Folders
- Use Electron's native `dialog.showOpenDialog` in `main` (never ask the user to type raw paths if avoidable).
- Store `recentProjects: Array<{ id, name, path, lastOpenedAt }>` in `settings.json`.
- If a recent folder no longer exists on disk, mark it unavailable in the UI and offer **Locate Folder…** or **Remove from Recents** (without deleting its historical spend in `usage-global.json`).
- **Path containment guard (`resolveSafeProjectPath`):** Every IPC read/write inside a project must resolve the path via `path.resolve(projectRoot, relativePath)` and assert it stays strictly inside `projectRoot` (preventing `..` path traversal or symlink escapes).

### Storing References (`references/`)
- When the user adds a file via native `dialog.showOpenDialog` or drag-and-drop:
  1. Copy the file into `<project>/references/` using a sanitized filename + short unique suffix (avoid collisions and weird Windows characters `<>:"/\|?*`).
  2. Compute `sha256` + `sizeBytes` + detected `mimeType` in `main`.
  3. Deduplicate: if an identical `sha256` already exists in `references/`, offer to reuse the existing `AssetRef` instead of duplicating bytes.
  4. Record the entry in `.muse/assets.json`.
- Text snippets pasted as references can be saved as UTF-8 `.md`/`.txt` files in `references/` so every reference is inspectable and portable on disk.

### Organizing Outputs (`outputs/<subfolder>/`)
- Every generation run writes its output artifact(s) into `outputs/<subfolder>/` where `<subfolder>` is validated (single or nested safe relative segments, no `..`, no reserved Windows names like `CON`/`PRN`/`NUL`).
- Default subfolder strategy: modality/workflow subfolder (e.g., `outputs/text/`, `outputs/images/`, `outputs/audio/`, `outputs/video/` or a user-selected custom subfolder per run/session).
- Support both binary outputs (images, audio, video) and text/JSON outputs (saved as `.md`, `.txt`, or `.json` alongside run metadata).
- Also provide a quick **"Reveal in File Explorer"** action (`shell.showItemInFolder(fullPath)` after path-containment check).

### Metadata & Cost Ledger Design (Per-Project + Global)
Each completed (or failed-but-billed) generation writes a `UsageLedgerEntry` atomically:

```ts
export interface UsageLedgerEntry {
  id: string                  // Run UUID
  projectId: string
  timestamp: string           // ISO 8601
  modelId: string
  modality: 'text' | 'image' | 'audio' | 'video' | 'multimodal' | 'other'
  status: 'completed' | 'failed' | 'cancelled'
  inputAssetIds: string[]     // Lineage: references AND/OR prior outputs used as input
  outputAssetIds: string[]    // Produced assets stored in outputs/<subfolder>/
  usage: {
    inputTokens?: number
    outputTokens?: number
    cachedTokens?: number
    imageCount?: number
    audioSeconds?: number
    videoSeconds?: number
    raw?: Record<string, number> // Preserve provider-specific usage fields
  }
  cost: {
    currency: 'USD'
    amount: number            // Estimated or reported cost
    source: 'api_reported' | 'pricing_table' | 'unknown'
    pricingVersion?: string
  }
  durationMs: number
  errorMessage?: string       // Redacted (never contains API key)
}
```
- **Per-project totals** (displayed in the top-corner widget when a project is open): derived from `.muse/ledger.json`.
- **Global totals** (displayed alongside or toggleable in the same top-corner widget): updated in `usage-global.json` atomically on every ledger append.
- **Concurrency safety:** Use an in-process async mutex/queue per JSON file path so simultaneous runs never clobber `ledger.json`, `assets.json`, or `usage-global.json`. Always write `file.tmp` → `fs.rename(tmp, file)`.

### Feeding Outputs Back as Inputs (Closed-Loop Lineage)
Use a single unified **`AssetRef`** abstraction across the entire app so references and prior outputs are interchangeable as inputs:

```ts
export interface AssetRef {
  id: string
  source: 'reference' | 'output'
  relativePath: string        // e.g. "references/style-a1b2.png" or "outputs/images/20261224-c3d4.png"
  fileName: string
  mimeType: string
  kind: 'image' | 'text' | 'audio' | 'video' | 'file'
  sizeBytes: number
  sha256: string
  createdAt: string
  originRunId?: string        // Set when source === 'output'
  promotedFromAssetId?: string
  previewUrl: string          // Custom protocol: muse-asset://<projectId>/<assetId>
}
```
- **How reuse works:**
  1. From any output card/preview, user clicks **"Use as Input"** (adds the `AssetRef` to the active composer's input chips for images, text, or files) or **"Save to References"** (copies to `references/` if they want to pin it separately).
  2. When executing the next run, the renderer sends only `inputAssetIds: string[]`.
  3. The main process looks up each `AssetRef` in `.muse/assets.json`, validates path containment, reads the file bytes (or UTF-8 text), and encodes them for the `dev.meta.ai` API request (base64 data URI, multipart upload, or text context block—per `docs/META_API_RESEARCH.md`).
  4. The new run records `inputAssetIds` in `.muse/ledger.json`, preserving full output→input lineage.

### Safe Local Media Previews (`muse-asset://` Protocol)
- Do **not** disable `webSecurity` and do **not** pass raw `file://` URLs to the renderer.
- Register a custom privileged scheme `muse-asset://` in `main` (via `protocol.registerSchemesAsPrivileged` before `app.whenReady()` and `protocol.handle('muse-asset', ...)` after).
- URL format: `muse-asset://<projectId>/<assetId>`.
- Handler resolves `(projectId, assetId)` against the open project's `.muse/assets.json`, verifies path containment, sets accurate `Content-Type`, and streams the file with `net.fetch(pathToFileURL(safePath).toString())` (or `Response` stream).

---

## 5. Recommended IPC Channel Surface (Blueprint)

All channels use `ipcMain.handle` / `ipcRenderer.invoke` with `zod` validation, plus one-way `webContents.send` events for streaming and live totals.

| Domain | Channels | Notes |
| --- | --- | --- |
| `auth` | `auth:getKeyStatus`, `auth:replaceKey`, `auth:clearKey` | Never returns key material or length |
| `projects` | `projects:listRecent`, `projects:openDialog`, `projects:open`, `projects:create`, `projects:close`, `projects:revealFolder` | Returns `ProjectSummary` (never leaks global secrets) |
| `assets` | `assets:list`, `assets:importDialog`, `assets:importPaths`, `assets:addTextReference`, `assets:promoteOutputToReference`, `assets:listSubfolders`, `assets:reveal`, `assets:delete` | All mutations path-validated in `main` |
| `runs` | `runs:execute`, `runs:cancel`, `runs:list`, `runs:get` | Streams chunks via `runs:streamEvent` (`webContents.send`) |
| `usage` | `usage:getSummary` (global + active project), `usage:listEntries` | Pushes `usage:updated` event on every ledger append |
| `models` | `models:list`, `models:getPricing` | Backed by findings in `docs/META_API_RESEARCH.md` |

---

## 6. Verification & Build Script Plan

Once scaffolded, recommended `package.json` scripts (using `npm`):
- `npm run dev` → `electron-vite dev`
- `npm run typecheck` → `tsc --noEmit` (covering `node` and `web` tsconfigs)
- `npm run test` → `vitest run`
- `npm run build` → `electron-vite build`
- `npm run dist:win` → `electron-vite build && electron-builder --win`
