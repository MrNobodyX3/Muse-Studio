# Muse Studio — Product & UI/UX Specification (`docs/SPEC.md`)

> Synthesized from user requirements, `docs/META_API_RESEARCH.md`, and `docs/STACK_AND_SECURITY.md`.

---

## 1. Visual Aesthetic & Design System (`dev.meta.ai` / Meta Astryx)

- **Theme:** **Dark-first** developer workspace with a clean **Light Mode** toggle in the top bar.
- **Dark Mode Tokens (Non-pure carbon/slate, avoiding `#000000` halation):**
  - `--bg-canvas`: `#0B0E14`
  - `--bg-surface`: `#121721`
  - `--bg-elevated`: `#181F2C`
  - `--border-subtle`: `#242D3D`
  - `--border-strong`: `#334155`
  - `--text-primary`: `#F1F5F9`
  - `--text-secondary`: `#94A3B8`
  - `--text-muted`: `#64748B`
- **Light Mode Tokens (Meta / Astryx):**
  - `--bg-canvas`: `#FFFFFF`
  - `--bg-surface`: `#F1F4F7`
  - `--bg-elevated`: `#F5F6F7`
  - `--border-subtle`: `#DEE3E9`
  - `--border-strong`: `#CED0D4`
  - `--text-primary`: `#1C2B33`
  - `--text-secondary`: `#5D6C7B`
  - `--text-muted`: `#8A8D91`
- **Brand & Semantic Accents:**
  - Meta Blue Primary CTA: `#0064E0` (hover `#0467DF`)
  - AI Sky Accent: `#0081FB` / `#00C6FF`
  - Success (completed): `#10B981`
  - Warning (queued / 429 retry): `#F59E0B`
  - Streaming / Active: `#06B6D4`
  - Error: `#EF4444`
- **Typography:**
  - UI Sans: `'Optimistic VF', 'Inter', -apple-system, 'Segoe UI', Roboto, sans-serif`
  - Monospace: `'JetBrains Mono', 'Cascadia Code', 'Fira Code', ui-monospace, monospace`
  - **Tabular numerals (`tabular-nums`)** on all cost, token, duration, and progress counters.

---

## 2. Application Layout (3-Pane Developer Workspace)

1. **Persistent Top Bar (48px height, always visible):**
   - **Left:** App brand mark ("Muse Studio"), **Project Switcher** dropdown (shows active project name & folder badge, "Open Folder…", "New Project…", Recent Projects).
   - **Center:** Mode/Studio tabs (`Reasoning`, `Image`, `Video`, `Voice`, `Segment`) + quick **Model Picker** pill.
   - **Right (Always Visible Top Corner):**
     - **Usage & Cost Pill:** Always shows live USD cost + token/unit count (e.g., `Project: $0.14 | Total: $1.82`), updating in real time on `usage:updated`. Clicking opens the **Usage & Cost Breakdown Drawer** (per-model spend, recent ledger entries, filter by project/global).
     - **API Key Status Pill:** Green dot `"Key Configured"` or Amber `"Set API Key"`. Clicking opens the **API Key Modal**.
     - **Theme Toggle** (Dark / Light).
2. **Collapsible Left Sidebar (260px):**
   - **References** section: list/grid of files in `references/`, `+ Import Files` button, `+ Add Text Note` button, drag-and-drop zone.
   - **Outputs** section: folder tree of `outputs/<subfolder>/` with `+ New Subfolder` button, filter by modality, and quick preview cards.
   - Every item in References or Outputs has quick hover actions: **Use as Input** (`+`), **Reveal in Explorer**, **Save to References** (for outputs), and **Delete**.
3. **Central Studio Canvas (Flex):**
   - Active studio view (streaming conversation/reasoning thread, image gallery/editor, video job timeline & MP4 player, voice transcription/realtime console, or SAM 3.1 segmentation canvas).
   - Bottom **Unified Composer**:
     - Attached **Input Chips** bar (shows both References and Prior Outputs being fed into the next run, with thumbnails and remove `×`).
     - Target **Output Subfolder** selector (defaults to modality subfolder, e.g., `outputs/images/`, or any custom subfolder).
     - Prompt textarea + **Run / Cancel** CTA (`Ctrl+Enter` to run).
4. **Collapsible Right Inspector (300px):**
   - **Model Selector** grouped by capability + **Sync Models** button (`GET /v1/models`).
   - **Model Parameters:** dynamically adapts to the active model:
     - Reasoning: `reasoning_effort` (`minimal`, `low`, `medium`, `high`, `xhigh`, `max`), `max_tokens`, `temperature`, System Prompt, Endpoint (`chat/completions` vs `responses`).
     - Image: model (`muse-image-2.0`/`1.0`), mode (`generate` vs `edit`), size/aspect ratio, count.
     - Video: duration (`4–30s`), aspect ratio, reference media slots.
     - Voice: batch transcribe vs realtime ASR vs realtime speech-to-speech.
     - SAM 3.1: text prompt / box / point prompt controls.
   - **Run Telemetry:** live status, elapsed time, input/cached/output/reasoning tokens, and estimated USD cost.

---

## 3. Feature Specifications

### 3.1 Hidden API Key Handling (Strict Write-Only UX)
- **Entering / Replacing:**
  - Modal contains a single `<input type="password" autoComplete="off" spellCheck={false} placeholder="Enter Meta Model API key (LLM_...)" />`.
  - **No reveal/eye icon.** **No prefilled value.** **No masked preview or character count** of the stored key.
  - Submitting calls `window.muse.auth.replaceKey(value)` and **immediately clears** the input state string (`''`) regardless of outcome.
- **When Configured:**
  - Displays only: `"API key is securely stored (Windows DPAPI)"` + `Last updated: <timestamp>`.
  - Actions: **"Replace Key"** (reveals blank write-only input), **"Test Connection"** (runs `GET /v1/models` in main process and returns pass/fail + model count), and **"Remove Key"** (confirmation dialog → `auth:clearKey`).
- **Corrupted / Unavailable State:**
  - If DPAPI decryption fails, show `"Stored key could not be decrypted. Please enter a new key."` with only the blank replacement input.

### 3.2 Always-Visible Usage & Cost Tracking
- **Top-Right Corner Widget:** Always mounted in `TopBar`, even when no project is open (shows Global total when no project is active; shows `Project $X.XX · Global $Y.YY` when a project is active).
- **Pricing Table (built-in defaults from `docs/META_API_RESEARCH.md`):**
  - `muse-wonder-1.0`: `$4.00` in / `$0.20` cached / `$20.00` out per 1M tokens.
  - `muse-spark-1.3` (and `1.2`/`1.1`): `$1.25` in / `$0.15` cached / `$4.25` out per 1M tokens.
  - `muse-ember-1.1`: `$0.07` in / `$0.002` cached / `$0.35` out per 1M tokens (`ember-1.0`: `$0.10`/`$0.004`/`$0.50`).
  - `muse-image-2.0`/`1.0`: `$0.01` per image.
  - `muse-video-2.0`: `$0.08` per second (output + input video).
  - `muse-voice-transcribe-1.0`: `$0.18` per hour (`$0.003`/min).
  - `muse-realtime-voice-1.0`: `$0.02` per minute.
  - `sam-3.1`: `$2.50` / 1,000 images; `$0.20` / 1,000 video frames.
  - Reasoning tokens are billed at the model's output token rate.
- **Cost Breakdown Drawer:** Shows total spend, breakdown by model, total tokens/images/video-seconds/audio-minutes, and a scrollable table of recent `UsageLedgerEntry` rows with timestamps and run status.

### 3.3 Project Organization & Local Folders
- Users select any local Windows folder via native Electron folder picker (`projects:openDialog`).
- Opening a folder initializes `.muse/`, `references/`, and `outputs/` non-destructively.
- Recent projects list persisted in `settings.json`; missing folders are flagged with **Locate Folder…** or **Remove**.

### 3.4 Reference Storage Inside Projects
- Import via native file dialog or drag-and-drop into the References panel.
- Files are copied into `<project>/references/` with sanitized names and SHA-256 deduplication.
- Text notes can be created directly as `.md` files in `references/`.

### 3.5 Organized Outputs in Subfolders
- Every run saves its output(s) to `<project>/outputs/<subfolder>/` (defaulting to `text`, `images`, `video`, `audio`, or `segmentation`, or any user-selected custom subfolder).
- Users can create custom subfolders from the sidebar or composer dropdown and open any output in Windows File Explorer.

### 3.6 Outputs as Inputs (Closed-Loop Chaining)
- Every output card (text markdown, generated image, generated video, audio transcript, segmentation mask) has a prominent **"Use as Input"** button and **"Save to References"** button.
- Clicking **Use as Input** attaches the output's `AssetRef` directly to the active composer's Input Chips bar—even when switching studios (e.g., generate an image with `muse-image-2.0` → click **Use as Input** → switch to `Video` studio to animate it with `muse-video-2.0`, or switch to `Reasoning` to analyze it with `muse-wonder-1.0`, or `Segment` with `sam-3.1`).
- Lineage (`inputAssetIds` → `outputAssetIds`) is persisted in `.muse/ledger.json` and displayed as clickable chips on run history cards.

### 3.7 Feature-Complete `dev.meta.ai` Studios
1. **Reasoning & Multimodal Studio:** Streaming SSE output, collapsible **Reasoning** block (`reasoning_content`), markdown + code copy blocks, multimodal input chips (images, PDFs, audio, video, text).
2. **Image Studio:** Text-to-image (`POST /v1/images/generations`) and multi-reference image editing (`POST /v1/images/edits`, up to 10 images), gallery grid with lightbox and one-click **Use as Input**.
3. **Video Studio:** Async job submission (`POST /v1/videos`), live polling status card, inline HTML5 `<video>` player with audio via `muse-asset://`, supports image/video/audio reference inputs.
4. **Voice & Audio Studio:** Batch audio transcription (`POST /v1/asr/transcribe`) with diarization/turn display + Realtime ASR (`WSS /v1/asr/realtime`) and Realtime Voice (`WSS /v1/voice/realtime`) session controls.
5. **Segmentation Studio (`sam-3.1`):** Image/video preview canvas, text prompt + click point/box prompt overlay, renders returned bounding boxes/masks and exports JSON + annotated output.
