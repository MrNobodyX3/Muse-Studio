# Meta Model API (`dev.meta.ai`) & Meta Muse Research

> **Research date:** December 2026
> **Scope:** Public documentation and web sources for `dev.meta.ai`, `api.meta.ai`, and the Meta Muse model family.
> **Note on verification:** All source links returned via search were Google Grounding redirect URLs pointing to `meta.ai` / `dev.meta.ai` and reputable third-party aggregators. Direct authenticated API calls (e.g., `GET /v1/models`) and live CSS inspection of `dev.meta.ai` were not performed. Gaps and unverified details are explicitly flagged in each section and summarized in [Section 6: Unverified / Publicly Unavailable Details](#6-unverified--publicly-unavailable-details).

---

## 1. Platform Overview

**`dev.meta.ai`** is Meta's developer portal and workspace for the **Meta Model API** (base URL `https://api.meta.ai/v1`), providing access to Meta's **Muse** family of frontier reasoning, agentic coding, multimodal generation, voice, and segmentation models, plus open-weight/local models and **Muse Code** (Meta's terminal/CI coding agent).

- **Developer Portal:** `https://dev.meta.ai`
- **API Base URL:** `https://api.meta.ai/v1` (or `https://api.meta.ai` when using Anthropic SDKs, which append `/v1/messages`)
- **Muse Code Install Scripts:**
  - macOS / Linux: `curl -fsSL https://dev.meta.ai/install.sh | bash`
  - Windows (PowerShell): `irm https://dev.meta.ai/install.ps1 | iex`
- **SDK Compatibility:** Drop-in compatible with OpenAI SDKs, Anthropic SDKs, LangChain, LiteLLM, and standard OpenAI-compatible CLIs. Because those libraries do not read `MODEL_API_KEY` automatically, pass the key explicitly during client initialization.

Sources: [dev.meta.ai](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQE1sxRSZm_7TT0dU87iwzTP4_hdA-cjFo4ChZ5Xnp8wJoTWSSpt9LaeMGIDRgHY5i-XutzTIU6alShCh8pVJjBMY5kiFLhq-M1g), [Meta Model API Docs](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHYRpuLFVscC0KKTjrMgtWT42N9AHfptA0Hwo1pJpDKwltgAmp9nwZq7yyTsBbE2lnKCiap6t5914iCdNNVYTWSTEdCL-xhmUC90yx0rktVOP54P0HZFJbOSEhew==), [Muse Code Docs](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQH2h6hKsMjnhAlXjmh1aQcQwWVBCVUIXi9vjxWxSUIQs1QgVbpA1dLA9bfUEPoyo_I1sWsEkqfjQzSmD5ab-aLlEc0WbzeRF1NcaUWgr6SoRinp52c7K0Q=).

---

## 2. Available Models (Meta Muse & Companion Models)

### 2.1 Hosted Reasoning & Agentic Models

| Model Name | API Model ID(s) | Context Window | Max Output Tokens | Input Modalities | Output Modalities | Capabilities & Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Muse Wonder 1.0** | `muse-wonder-1.0` | **1,048,576** (1M) | 131,072 | Text, image, video, audio, PDF | Text (+ internal reasoning) | Frontier model for complex software engineering, multi-file repo changes, long-horizon agent orchestration, parallel tool calls, and native computer use (driving desktops from screenshots). Note: *Muse Wonder Full* is reportedly exclusive to higher-tier Muse Code subscriptions. |
| **Muse Spark** | `muse-spark-1.3`, `muse-spark-1.2` *(Muse Code default)*, `muse-spark-1.1` | **1,048,576** (1M) | *Not publicly verified* | Text, image, video, audio, PDF | Text (+ internal reasoning) | Primary reasoning and coding model for agentic workflows, strong cross-modal perception (interfaces, documents, diagrams). Older "Contributor" API variants have been retired from the API. |
| **Muse Ember** | `muse-ember-1.1`, `muse-ember-1.0` | **1,048,576** (1M) | Up to 512K *(v1.0 baseline; v1.1 unverified)* | Text, image, video, audio, PDF | Text (+ internal reasoning) | Lightweight, high-volume multimodal execution model designed for sub-agents, parallel tool calls, targeted code subtasks, extraction, routing, and classification. Recommended in a plan-and-execute pattern paired with Wonder/Spark. |

*Note on gateways:* Third-party gateways (e.g., Mastra, LiteLLM) sometimes prefix IDs as `meta/<model-id>` (e.g., `meta/muse-wonder-1.0`, `meta/muse-voice-transcribe-1.0`). On the direct Meta Model API (`api.meta.ai`), use the bare ID (e.g., `muse-spark-1.3`). Always call `GET /v1/models` to fetch the authoritative live registry.

### 2.2 Media Generation Models

| Model Name | API Model ID(s) | Input Modalities | Output Modalities | Capabilities & Parameters |
| :--- | :--- | :--- | :--- | :--- |
| **Muse Image** | `muse-image-2.0`, `muse-image-1.0` | Text, up to 10 reference images (for edits) | Image | Agentic image generation and multi-step refinement; can invoke search or write/execute code (e.g., QR codes, data plots), maintains visual consistency across references. |
| **Muse Video** | `muse-video-2.0` *(also referenced as `muse-video-2` / `muse-video`)* | Text, reference image, reference video, audio | Video (MP4) with native synchronized audio | Generates **4–30 second** clips at **720p** across various aspect ratios; supports video editing/continuation and strong object/style consistency. |

### 2.3 Voice, Speech & Audio Models

| Model Name | API Model ID | Protocol / Endpoint | Input / Output | Capabilities |
| :--- | :--- | :--- | :--- | :--- |
| **Muse Voice Transcribe** | `muse-voice-transcribe-1.0` | HTTP `POST /v1/asr/transcribe` (batch) or WebSocket `wss://api.meta.ai/v1/asr/realtime` | Audio (WAV, Ogg Opus up to 10 min / 32 MB; or raw PCM stream) → Text transcript | Speech-to-text transcription with turn boundaries and speaker diarization/labels. |
| **Muse Realtime Voice** | `muse-realtime-voice-1.0` | WebSocket `wss://api.meta.ai/v1/voice/realtime` | Realtime audio ↔ Realtime audio (+ optional delegation to text models like Muse Ember) | Low-latency conversational speech-to-speech. |

### 2.4 Perception & Segmentation Models

| Model Name | API Model ID | Endpoint | Input / Output | Capabilities |
| :--- | :--- | :--- | :--- | :--- |
| **SAM 3.1 (Segment Anything Model)** | `sam-3.1` | `POST /v1/responses` | Images or video + text prompts (short noun phrases) or geometric prompts (boxes, points, masks) → Bounding boxes & pixel-accurate masks | Object detection, segmentation, and tracking across images and video. Official parser SDKs: `@meta-sam/parser` (TS/JS) and `meta-sam-parser` (Python). Broader research line includes SAM 3D and SAM Audio (API availability unverified). |

### 2.5 Open-Weight / Local Models

| Model Name | Architecture & Parameters | Context Window | License | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Muse Spark Open** | Sparse MoE — **816B total / 42B active** | 1,048,576 (1M) | **Muse Model License** (attribution, acceptable use, separate commercial agreement/revenue threshold — not Apache 2.0) | Open-weight variant of Muse Spark. |
| **Muse Glimmer 1.5** | Dense Causal Transformer — **~29.6B** (~30B) | 1,048,576 (1M+) | **Apache 2.0** | Local multimodal (text, image, video) model for agentic & coding tasks; ships with quantization-aware checkpoints (e.g., NVFP4, INT4). |

Sources: [Muse Wonder](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHFkV_u1b-hWl_a-cOZplLFRntWEprH9DhxQbPSh9A749hStAgScU6NgfM18NeGothMgH12_upia-parx0xX_7djtQvxWVpW8gY-fErE1g0EI7jrsvajPb10g==), [Muse Ember](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHrm_WK9IfEo880JdxW6BC1yXc9kmOqdG7m0RlDrLcIlSYZbS6Y_AQXIKyD_39JoJBekChp9skAt7si8ei2sR6H_pfiK7c71KZ6Ie8iMtjMGtlcjILxt9HAErQ=), [Muse Glimmer 1.5](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFFAUKKewTABsjSXyzCzzxXzuy3n69ZMKug_IRzIa8XpeW3rOmwFATx-xecxXdbXQPGfM9K_hTf37hJIbMXts7qs30G7TRFnlL54Xk0iGsaC0Q3qDa_82iu8uK), [Muse Image](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHfb0SNRm9B94xjrMMhME1E5RT6amgVcni75zry-obDVMuCOjxq_6exfWyokVvtNn7E9lDnO7PUow5Jq79xw_6NB0fWnbD2L4P4-pKrizJidMLtVjaK3SeeWaUG), [Muse Video](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGrocRjQpNzl32mEeiGF6VAbzheKifr62lxeO0AsWtgVlhZJ_094fgV_q0AR2jARbLbP8bf9ax7J68c0tix1lsBRWnhgM4HoBaSmlEbUKhfFbfuFib1fRPaXJwh), [SAM 3.1](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEoMplyf5YoOQjkyrgb9tycThVUsUZLGEbeOb-FZWuGF00txirbboHBV_TEjVLXBCyCAOjCtVMHknWJsOiuTfi2rX8xmeWgD62TY86OVxVBvNj8EdvPwhmhIyCO), [HoneyHive Comparison](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEAjLJRRThdB7Wn0T8LpJENGO5x6cFdAjidTlXldwUdg9Ooe444qy5yZw4WrcJGVrn3Rnzdq69u_NwMjantKNPeK0SEqYNOnV_Ejy5K3oJ0rX27QXB33psj73yeQ8a__0H9R1wvg==), [OpenLM](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEJq1ldHCZmgWw_4tFuYbsTikkVXLbHUn71wJ0TfvXPSz-VAr0ox623eY_DrqxfxrAjPKYiqfUoQkV4KoOgT4iJGAhRuvukGwZ9Cw6CA4gPbBHezcwfsYY=), [Hugging Face Glimmer 1.5](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFbrapy7_QwRfP2j8P-VQbDJFpDvW5Cf3gs6c27JE2ARzvDXXaocHKTBe6crqErNFRDRtHXSLO8XTm4v-2y_SKS3vMLHIKZWFRYYpvai7mYfTKEvY6yHeeGN8XFs3yAqQXnA5ZYKjrfn1HJvP0bujrrHj8=).

---

## 3. API Endpoints, Authentication, Schemas & Streaming

### 3.1 Authentication
- **API Key Format:** Generated in the Meta Model API dashboard. Keys typically start with `LLM_` followed by a numeric ID and secret string (e.g., `LLM_1607358788850350_...`).
- **HTTP Header:** Standard Bearer token:
  ```http
  Authorization: Bearer $MODEL_API_KEY
  ```
  - On `POST /v1/messages` (Anthropic-compatible), `x-api-key: <MODEL_API_KEY>` is also accepted.
- **WebSocket Auth:** For `wss://api.meta.ai/v1/asr/realtime`, credentials are passed in the **initial JSON handshake frame** rather than HTTP headers.
- **Unauthenticated:** `GET /v1/status` (health check).

### 3.2 Complete Endpoint Inventory

| Category | Method & Path | Purpose |
| :--- | :--- | :--- |
| **Health** | `GET /v1/status` | Service health status (unauthenticated). |
| **Models** | `GET /v1/models` | List available models (newest-first, `{"object":"list","data":[...]}`). |
| | `GET /v1/models/{model}` | Retrieve metadata for a specific model ID. |
| **Responses (Agentic)** | `POST /v1/responses` | Server-managed agentic generation with reasoning replay; also used for `sam-3.1`. Supports background execution & streaming via `?stream=true` on `GET /v1/responses/{id}`. |
| **Chat Completions** | `POST /v1/chat/completions` | OpenAI-compatible messages-array endpoint (text + multimodal inputs). |
| **Messages** | `POST /v1/messages` | Anthropic-compatible wire-format adapter (`anthropic-version` header accepted/ignored). |
| **Image Generation** | `POST /v1/images/generations` | Generate images from text prompt (`muse-image-2.0` / `muse-image-1.0`). |
| | `POST /v1/images/edits` | Edit or combine up to 10 input images with text instructions. |
| **Video Generation** | `POST /v1/videos` | Create async video generation job (returns job object immediately). |
| | `GET /v1/videos` | List video generation jobs. |
| | `GET /v1/videos/{video_id}` | Poll job status and metadata. |
| | `GET /v1/videos/{video_id}/content` | Download completed MP4 clip with synchronized audio. |
| **Audio / Voice** | `POST /v1/asr/transcribe` | Batch transcription (`multipart/form-data`, WAV / Ogg Opus, ≤ 10 min / 32 MB). |
| | `WSS /v1/asr/realtime` | Realtime streaming ASR (raw PCM in → live transcripts, turns, speaker labels out). |
| | `WSS /v1/voice/realtime` | Realtime speech-to-speech (`muse-realtime-voice-1.0`). |
| **Files & Containers** | `POST /v1/files`, `GET /v1/files`, `GET / DELETE /v1/files/{file_id}` | Upload/manage media and context files for multimodal calls. |
| | `/v1/containers` | Manage sandboxed code-execution containers. |

### 3.3 Reasoning Control Parameters

Native reasoning models (`muse-wonder-1.0`, `muse-spark-*`, `muse-ember-*`) generate internal reasoning tokens before producing final output.

- **Chat Completions (`POST /v1/chat/completions`):** Top-level `reasoning_effort` string.
- **Responses API (`POST /v1/responses`):** Nested `reasoning: { "effort": "..." }`.
- **Anthropic Messages (`POST /v1/messages`):** `thinking` object.
- **Allowed `effort` values:** `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`, `"max"` (on select models including Wonder 1.0, Spark 1.3, Ember), `"none"` (returns **HTTP 400** on native reasoning models that require reasoning).
- **Billing & Accounting:** Reasoning tokens count toward `max_tokens` / `max_output_tokens`, are reported in `usage` as `reasoning_tokens`, and bill at the **output token rate**.

### 3.4 Request / Response Examples

#### Chat Completions (`POST /v1/chat/completions`)
```bash
curl https://api.meta.ai/v1/chat/completions \
  -H "Authorization: Bearer $MODEL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "muse-spark-1.3",
    "reasoning_effort": "high",
    "messages": [{"role": "user", "content": "Hello"}],
    "stream": true
  }'
```

#### Responses API (`POST /v1/responses`)
```bash
curl -X POST "https://api.meta.ai/v1/responses" \
  -H "Authorization: Bearer $MODEL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "muse-wonder-1.0",
    "reasoning": {"effort": "high"},
    "input": [{"role": "user", "content": "Plan a refactor"}]
  }'
```

#### Anthropic Messages (`POST /v1/messages`)
```bash
curl -X POST "https://api.meta.ai/v1/messages" \
  -H "Authorization: Bearer $MODEL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "muse-spark-1.3",
    "max_tokens": 1024,
    "system": "You are a concise assistant.",
    "messages": [{"role": "user", "content": "What is the capital of France?"}]
  }'
```

### 3.5 Streaming (Server-Sent Events)

All three text generation endpoints support SSE streaming (`Content-Type: text/event-stream`):

1. **Chat Completions (`stream: true`):** Standard OpenAI chunks; incremental text arrives in `choices[0].delta.content`, internal reasoning deltas in `choices[0].delta.reasoning_content`.
2. **Responses API (`stream=true`):** Typed lifecycle events including `response.created`, incremental output text blocks, and terminal `response.completed`, ending with `data: [DONE]`. Supports resuming/attaching to in-progress background runs via `GET /v1/responses/{id}?stream=true`.
3. **Anthropic Messages (`stream: true`):** Standard Anthropic SSE event sequence:
   - `message_start` → `content_block_start` → `content_block_delta` (repeated for text/thinking) → `content_block_stop` → `message_delta` → `message_stop`.

### 3.6 Error Format

OpenAI-style JSON error envelope:
```json
{
  "error": {
    "message": "...",
    "type": "...",
    "param": "...",
    "code": "..."
  }
}
```

### 3.7 Verified Media, Video, ASR & SAM Request Schemas

The following schemas are implemented and verified in Muse Studio:

- **Image Generation / Edits (`POST /v1/images/generations`, `POST /v1/images/edits`):**
  - Strictly accepts `size` (`WIDTHxHEIGHT` or `"auto"`) — rejects `aspect_ratio`.
  - `muse-image-2.0` ignores/does not support `quality` (omit it for 2.0).
  - Edits accept a JSON `images` array (`{ "image_url": "data:..." }` or `{ "file_id": "..." }`, up to 10 images for `muse-image-2.0`).
- **Video Generation (`POST /v1/videos`, `GET /v1/videos`, `GET /v1/videos/{id}`, `GET /v1/videos/{id}/content`):**
  - Strictly requires `application/json` (not `multipart/form-data`).
  - Fields: `model`, `prompt`, `duration` (`4`–`30` or `"auto"`), `ratio`, `resolution`.
  - Continuation: `previous_video: { "video_id": "..." } | { "video_url": "data:..." }` continues from the prior clip's final frame.
  - References: `reference_images` (≤ 20), `reference_videos` (≤ 5), `reference_audios` (≤ 5), addressed positionally in `prompt` as `@Image1`, `@Video1`, `@Audio1`, etc.
  - `GET /v1/videos` supports `limit`, `order`, and `cursor` query parameters.
- **Batch ASR (`POST /v1/asr/transcribe`):**
  - `multipart/form-data` with a `request` JSON part (`model`, `audioEncoding`: `"WAV"` | `"OGG_OPUS"`, `mode`: `"DIARIZATION"` | `"PUSH_TO_TALK"`, optional `language`/`prompt`) and an `audio` file part (mono 16-bit PCM WAV at 16/24 kHz or Ogg Opus, ≤ 10 min / 32 MB).
- **Segmentation (`sam-3.1` via `POST /v1/responses`):**
  - Supports text noun phrases, boxes, and point prompts; files >10 MB are uploaded via `POST /v1/files`. Responses may return structured JSON or `<Nf>` frame tokens.

Sources: [Meta Model API Reference](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHenAUnij8uSwZrYl1M1X7KxYR21T-k62Q56PSGkQSXPA9Eu6RLmEkh0T17RIuPD3DPqzrppddW3kar15FPou1lNAapb974COq6NuOcmsHruVvNjL7x2f61oi2W), [Auth Docs](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGltWU0w_pG4kGqjgPXq9hsnIBF3Jd-kS6GoGWlCPW5ZYFaSQ-hKyM-YiOfWPIsK_3zAUPh1qzJ496Sf7A9Af_v1SqjZ7IJu_hGoEHCpz5jvp2TirGET1kZ5fCy0g==), [Streaming Docs](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQErvTHmc8HgZoaSyq7gOF1tNSIRXGx0YsCQiFy5g_IIfi3dT8G2pWF0A_-nG94ozB27WJrZb78ddoZBolVbbjEQqBJ17ItaFaYGRxTGFeN98Ni03wgnCMc8GPECRneE8hEzCVrDF7UcZv-y6w==), [Messages API](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGFf18PFndlnFgq0kVNgJjrMifLPMfG1P9cJu6cLvtA2gyMpKelgwAOt8WwhKd_839GghvXV6JDVqy4man2SGId6AiJSdlXkImzfDEH9R4EoaySzFH3gvE6IHFD5pU5nuqz), [Reasoning Docs](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEiGAjgGDROHY9YnZo7iytO8WcGZEp8Zc6SWPbhCx7xbnSe9-p9okHrvFWEuq4bjV5fTu-I5ZMvQNmO9S-cTB175BRX0I4nc42sjI4iAv7y7rY1nIj9aMQ=), [ASR Realtime](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFEQqPd5aAQyVKMmIRU9RMx8_vG_gpqSu59KcuqgQISkFM4FeiWmsV0RyObODty-XOuUQCi7SSGzQmugxpad45ay4bcr--DSytQjDOtsfLDCosrr3793SqxaVT8Mu1ga1ZFTQufKLUxXl-WuQ==), [ASR Batch](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGJaIW8ByF0jSYLE6iJHe7e-PZEQSKWIk_VbuG1LWhdUhZ0quknIAXrlvGm4k_FzXsX5WoRT5Fi_e7r2os7WFsOHGh8Bj_0DeOi3dMgOstNi9fvC3gvNoaq9XOSSqiFSkVKmw0hNo03JMmI7YJm).

---

## 4. Pricing & Rate Limits

### 4.1 Pricing Modes
- **Standard Mode (API):** Pay-as-you-go with no upfront commitments or minimums. Prompts, code, context, and responses are **not** used to train Meta models. This is the **only** mode available on the Meta Model API.
- **Contributor Mode (Muse Code only):** Discounted / higher-limit tier available via Muse Code subscription in exchange for permitting Meta to use interaction data for training. (Legacy Contributor API model variants have been retired.)

### 4.2 Token-Based Pricing (per 1M tokens)

| Model | Input | Cached Input | Output (incl. reasoning) | Long-Context Surcharge |
| :--- | :--- | :--- | :--- | :--- |
| `muse-wonder-1.0` | **$4.00** | **$0.20** | **$20.00** | None |
| `muse-spark-1.3` *(standard)* | **$1.25** | **$0.15** | **$4.25** | None |
| `muse-spark-1.3` *(legacy contributor ref)* | $0.10 | $0.002 | $0.20 | Retired from API |
| `muse-ember-1.1` | **$0.07** | *$0.002 (reported)* | **$0.35** | None |
| `muse-ember-1.0` | **$0.10** | **$0.004** | **$0.50** | Legacy v1.0 had >200K tier |

### 4.3 Non-Text / Media / Tool Pricing

| Model / Feature | Unit | Price | Notes |
| :--- | :--- | :--- | :--- |
| **Muse Image** (`muse-image-2.0` / `1.0`) | Per image returned | **$0.01** (~$0.0105 on some configs) | Flat rate across supported output sizes. |
| **Muse Video** (`muse-video-2.0`) | Per second | **$0.08 / sec** | Input video for editing/continuation is also billed at $0.08 / sec. |
| **Muse Voice Transcribe** (`muse-voice-transcribe-1.0`) | Per hour / minute | **$0.18 / hour** ($0.003 / min; $3.00 / 1,000 min) | Applies to audio processed. |
| **Muse Realtime Voice** (`muse-realtime-voice-1.0`) | Per minute | **$0.02 / min** ($1.20 / hour) | Base connected audio rate; delegated text model tokens billed separately. |
| **SAM 3.1** (Images) | Per 1,000 images | **$2.50 / 1,000** ($0.0025 / image) | — |
| **SAM 3.1** (Video) | Per 1,000 frames | **$0.20 / 1,000 frames** | Typically minimum 50 frames per request. |
| **Web Search Grounding** | Per 1,000 queries | **~$2.50 / 1,000 queries** | Verify exact live card on `dev.meta.ai`. |

### 4.4 Rate Limits & Backoff

- **Scope:** Enforced **per team/account** across distinct metrics (RPM, TPM).
- **TPM Reservation Behavior:** When a request starts, the API reserves its maximum possible output tokens against your TPM quota, then releases unused capacity once the request finishes.
- **Documented Hard Limit:** Asynchronous background submissions (`background: true`) are limited to **600 submissions per minute per team**.
- **HTTP 429 Handling:** Returns HTTP `429 Too Many Requests` with an OpenAI-style error payload and often a `Retry-After` header.
- **Recommended Retry Strategy:**
  1. Honor `Retry-After` when present.
  2. Otherwise use exponential backoff with random jitter starting at **~500 ms**, doubling on consecutive 429s.
  3. Already-running background jobs are unaffected when new submissions hit 429.

Sources: [Meta Pricing](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGR4OObmSA_IQVe85VMVoiEcE7znrZlhoNy3m_HskqqBtD2IuSnue5lF1t-y25t9_0ga965g2TaEhlnTIF4J5mE7Ft7PjT9CQBBCxmelIJ4LD58eE9OuOVPsUvGrPAwESP), [Rate Limits Docs](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEE-L1s2rQlg_XnQHyaBRNcXMGtOjQOs4VgvrNmrFNffIU1TqpmSCe6EkNKh5xbWLszOEy3IqmZ07o05ZaB8mCK-EVG2OFdzTdyrH76SmqZw5qVsmNTWu2P8dlmCj4JFCq-0w==), [SAM Pricing](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHwfrCOno7YFWlCeHep77-dd4WtzdbPE1eVDxpNBTI8TIqqa8kgIyOXfuCjzq6ZZS7SHCbp-7j6dz33Veq6362yZFfRyvYZ-zh36q4CeBKCAVA4IfCi5BI=), [OrcaRouter](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHGZbHCvGhCNBKGMOx7gYfccaramnDTO78XE3Xgq0kT-Z02W4hvKc3-yy-PHpjEuNqNgluwsizdRNYF-imQE3dKDAFnLdWBQ7o6D1wNtqvP67jyvIUYpk97I099AamyAA0CjDDufzMWHKXr1zHu-GKl_3gFSstnlQ==).

---

## 5. Visual Style, Layout, Typography & UX Patterns

> **Important caveat:** The exact compiled CSS tokens of `dev.meta.ai` were not directly inspected via browser/DevTools. The tokens and patterns below reflect Meta's published **Astryx** design system (Meta's open-source StyleX-based React design system powering internal/AI apps) and Meta AI / Meta developer portal conventions.

### 5.1 Layout & Workspace Architecture
- **Three-pane / Split Developer Workspace:**
  - Collapsible **left sidebar** for primary navigation (Models, Playgrounds, API Keys, Docs, Usage/Logs).
  - **Central canvas** for interactive chat/agent output, code diffs, media preview, or terminal logs.
  - **Contextual right inspector** (collapsible) for model selection, parameters (`reasoning_effort`, `max_tokens`, `temperature`, system prompt), JSON/curl code snippets, and token/cost telemetry.
- **Modular Cards & Dense Data Blocks:** Componentized cards, clean data tables, and copyable terminal/code snippet blocks designed for rapid scanning of endpoints, token counts, and statuses without visual clutter.

### 5.2 Color Palette & Surface Strategy
- **Dual-Theme (Dark-First Developer Feel + Clean Light Mode):** Token-driven via CSS custom properties so interactive controls preserve contrast across modes.
- **Non-Pure Neutrals:** Deep slate/carbon dark surfaces with subtle tonal elevation (avoiding harsh `#000000` and stark 100% white text to prevent halation).
- **Light Mode Reference Tokens (Meta / Astryx):**
  - Primary Brand CTA (**Meta Blue**): `#0064E0` (hover/alt `#0467DF`)
  - AI Bright Blue / Sky Accent: `#0081FB` / `#00C6FF`
  - Primary Background: `#FFFFFF`
  - Secondary Surface / Soft Gray: `#F1F4F7` / `#F5F6F7`
  - Border / Divider: `#DEE3E9` / `#CED0D4`
  - Primary Heading Text: `#1C2B33` / `#050505`
  - Body Text: `#5D6C7B` / `#65676B`
  - Muted Text: `#8A8D91`
- **Semantic / Status Accents:** Muted emerald greens (success/completed), ambers (queued/rate-limited/warning), cyans (active/streaming), and subtle reds (error) for API metrics, syntax highlighting, and job lifecycle states.

### 5.3 Typography
- **UI Sans-Serif:** Neutral grotesque / geometric sans-serif (Meta brand surfaces use **Optimistic VF** paired with clean system sans fallbacks like `Inter`, `-apple-system`, `Segoe UI`, `Roboto`, `sans-serif`).
- **Monospace:** Predictable, high-legibility monospace (`JetBrains Mono`, `Fira Code`, `Cascadia Code`, `ui-monospace`, `monospace`) for API keys, model IDs, JSON payloads, terminal outputs, and token counters (with tabular numerals `font-variant-numeric: tabular-nums` recommended for live metrics).
- **Hierarchy:** Restrained font-weight contrast (400 regular, 500 medium, 600 semibold) distinguishing headers, metadata labels, and body copy.

### 5.4 Recommended UX Patterns for Our Chromium App
1. **Model Picker grouped by capability:** Reasoning (`muse-wonder-1.0`, `muse-spark-1.3`, `muse-ember-1.1`), Image (`muse-image-2.0`), Video (`muse-video-2.0`), Voice (`muse-voice-transcribe-1.0`, `muse-realtime-voice-1.0`), Segmentation (`sam-3.1`), plus live sync button hitting `GET /v1/models`.
2. **Collapsible Reasoning Drawer:** Stream `reasoning_content` / thinking deltas inside a distinct, muted expandable block above the final assistant reply, with a live `reasoning_effort` selector (`minimal` → `max`).
3. **Async Video Job Card:** Show queued/rendering progress while polling `GET /v1/videos/{id}`, then inline MP4 player with audio via `GET /v1/videos/{id}/content`.
4. **Cost & Token Pill:** Display input / cached / output / reasoning token counts and estimated USD cost per message using Section 4 rates.
5. **Bring-Your-Own-Key Auth Bar:** Secure local storage for `MODEL_API_KEY` (`LLM_...`), masking display, with a connection test hitting `GET /v1/models`.

Sources: [Astryx GitHub](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFljyPR_Vp6PlrLQbeXXvaG8N03g9qolDgH1JtcWNi7ljCrl_t8vti0W_N5mrEltWomLk484wSV5rgqHQt8gBo7l1uMiK_IdwgwXI0XWqoD0ubQnpI=), [Design Systems Surf](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGnZv4RA4xw7TfAVhWdzcQVyLcigvK_ckgHIWvO_UyeCHeYYKjj9LV05GR_LDmvLETB3cWvG8WSHFUY-fjY0CL9bP27kkNqKFUmlv0xHjQTIgY054lLeRPp6IDF2dQe4tamDK5rYyI=), [Meta Color Palette Reference](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHsgPzfh5C0raRpJfqvO5gc55o83zSppN5pNwIdOo4h2GPef0H4OvXSquPo_ZV56U2y9FQp5ca7kaApccISKJosZwMzJsYaw8PX3vfLOOlWKi9Li94-IqtbF1ZqXa_-No9pfHgsHgA=), [Open Design AI](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQF0sXK0sIWcgNoG7AvsPwfhXHhTky0L0kylzF__h3lq-nnxoRAfRVzUS8mpWdfWeypzMFInwwuCcToOIsTgLm2GpVcImjxnu9LIdUa0yfr-ekqArjV8aMhfFRIk0NQvMmkiOsFvgKTN5w==).

---

## 6. Unverified / Publicly Unavailable Details

The following items could not be verified from public search results and should be confirmed against an authenticated `MODEL_API_KEY` or direct inspection of `dev.meta.ai`:

1. **Exact Live Model List:** Whether older versions (`muse-spark-1.1`, `muse-spark-1.2`, `muse-ember-1.0`, `muse-image-1.0`) or newer point releases are currently active in `GET /v1/models`, and whether `muse-wonder-full` is accessible via API or strictly Muse Code subscriptions.
2. **Exact `max_output_tokens`:** Not publicly verified for `muse-spark-1.3` and `muse-ember-1.1` (only `muse-wonder-1.0` at 131,072 and `muse-ember-1.0` up to 512K were cited).
3. **Exact Rate-Limit Tier Tables:** Specific numeric RPM/TPM ceilings per spending/account tier are not published openly (only the 600 background submissions/min/team limit and HTTP 429 + `Retry-After` contract are documented).
4. **Webhook & Realtime Voice Details:** Exact webhook fields for async media jobs and full server-event schemas for `wss://api.meta.ai/v1/voice/realtime` remain partially unverified; core REST schemas for images, videos, batch ASR, and `sam-3.1` are documented in Section 3.7.
5. **Exact Dark-Mode Hex Tokens on `dev.meta.ai`:** Live CSS custom properties (`--bg-*`, `--text-*`, border radii, spacing scale) of the current `dev.meta.ai` web app were not scraped directly; Section 5 uses published Meta / Astryx tokens as the closest verified baseline.
