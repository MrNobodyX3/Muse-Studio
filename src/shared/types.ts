/**
 * Shared TypeScript contracts for Muse Studio.
 * Imported by Main, Preload, Renderer, and Tests.
 */

// ---------------------------------------------------------------------------
// Core Enums & Unions
// ---------------------------------------------------------------------------

export type StudioMode = 'reasoning' | 'mixed' | 'image' | 'video' | 'voice' | 'segment'

export type ModelCapability =
  | 'reasoning'
  | 'image'
  | 'video'
  | 'voice_asr'
  | 'voice_realtime'
  | 'segmentation'

export type Modality = 'text' | 'image' | 'video' | 'audio' | 'pdf' | 'json' | 'mask'

export type ReasoningEffort = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export type ReasoningEndpoint = 'chat_completions' | 'responses' | 'messages'

export type AssetKind = 'reference' | 'output'

export type DefaultSubfolder = 'text' | 'images' | 'video' | 'audio' | 'segmentation'

export type RunStatus =
  | 'queued'
  | 'running'
  | 'streaming'
  | 'polling'
  | 'retrying'
  | 'completed'
  | 'failed'
  | 'cancelled'

export type ThemeMode = 'dark' | 'light'

export type ImageMode = 'generate' | 'edit'

export type VoiceMode = 'batch_transcribe' | 'realtime_asr' | 'realtime_voice'

// ---------------------------------------------------------------------------
// IPC Envelope & Errors
// ---------------------------------------------------------------------------

export type IpcErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'KEY_MISSING'
  | 'KEY_CORRUPTED'
  | 'ENCRYPTION_UNAVAILABLE'
  | 'NOT_FOUND'
  | 'PATH_FORBIDDEN'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'BUDGET_LIMIT_EXCEEDED'
  | 'API_ERROR'
  | 'NETWORK_ERROR'
  | 'CANCELLED'
  | 'INTERNAL_ERROR'

export interface IpcErrorPayload {
  code: IpcErrorCode
  message: string
  statusCode?: number
  errorType?: string
  errorParam?: string
  errorCode?: string
}

export interface RateLimitInfo {
  limitRequests?: number
  remainingRequests?: number
  limitTokens?: number
  remainingTokens?: number
}

export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: IpcErrorPayload }

// ---------------------------------------------------------------------------
// Authentication (Strict Write-Only Hidden API Key)
// NEVER add rawKey, preview, prefix, suffix, mask, or length fields here.
// ---------------------------------------------------------------------------

export type ApiKeyState = 'configured' | 'missing' | 'corrupted' | 'unavailable'

export interface ApiKeyStatus {
  configured: boolean
  state: ApiKeyState
  updatedAt: string | null
  encryptionBackend: 'dpapi' | 'none'
  message?: string
}

export interface ConnectionTestResult {
  connected: boolean
  modelCount?: number
  latencyMs?: number
  message: string
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export interface ProjectMetadata {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  defaultSubfolder: string
  defaultModelId: string
}

export interface ProjectSummary extends ProjectMetadata {
  rootPath: string
  lastOpenedAt: string
  exists: boolean
  assetCount?: number
  totalCostUsd?: number
}

export interface WorkspaceProjectItem {
  id: string
  name: string
  folderName: string
  rootPath: string
  createdAt: string | null
  updatedAt: string | null
  lastOpenedAt?: string | null
  defaultSubfolder?: string
  defaultModelId?: string
  initialized: boolean
  exists: boolean
  assetCount?: number
  totalCostUsd?: number
}

export interface WorkspaceProjectsState {
  workspaceRootPath: string | null
  workspaceExists: boolean
  projects: WorkspaceProjectItem[]
  activeProject: ProjectSummary | null
}

export interface ProjectsChangedEvent {
  activeProject: ProjectSummary | null
  recentProjects: ProjectSummary[]
}

// ---------------------------------------------------------------------------
// Assets (References & Outputs)
// ---------------------------------------------------------------------------

export interface AssetMetadata {
  width?: number
  height?: number
  durationSec?: number
  prompt?: string
  originalPrompt?: string
  enhancedPrompt?: string
  promptReasoningModelId?: string
  modelId?: string
  remoteVideoId?: string
  label?: string
  excerpt?: string
  frameCount?: number
  speakerCount?: number
}

export interface AssetRef {
  id: string
  projectId: string
  kind: AssetKind
  modality: Modality
  filename: string
  originalName?: string
  relativePath: string
  subfolder?: string
  mimeType: string
  sizeBytes: number
  sha256: string
  createdAt: string
  sourceRunId?: string
  promotedFromAssetId?: string
  /** Safe renderer preview URL: muse-asset://<projectId>/<assetId> */
  url: string
  metadata?: AssetMetadata
}

export interface AssetsUpdatedEvent {
  projectId: string
  reason: 'import' | 'output' | 'delete' | 'promote' | 'subfolder' | 'refresh'
  assets?: AssetRef[]
  subfolders?: string[]
  changedAssetId?: string
}

export interface AssetTextContent {
  assetId: string
  filename: string
  relativePath: string
  content: string
  mimeType: string
}

// ---------------------------------------------------------------------------
// Models & Pricing
// ---------------------------------------------------------------------------

export type PricingUnitType =
  | 'tokens'
  | 'image'
  | 'video_second'
  | 'audio_minute'
  | 'sam_image'
  | 'sam_video_frame'
  | 'free'

export interface ModelPricing {
  unitType: PricingUnitType
  inputPer1MTokens?: number
  cachedInputPer1MTokens?: number
  /** Also applies to reasoning_tokens on native reasoning models. */
  outputPer1MTokens?: number
  perImage?: number
  perVideoSecond?: number
  perAudioMinute?: number
  per1KSamImages?: number
  per1KSamVideoFrames?: number
  notes?: string
}

export interface ReasoningParameterCapabilities {
  endpoints: ReasoningEndpoint[]
  reasoningEfforts?: ReasoningEffort[]
  defaultReasoningEffort?: ReasoningEffort
  supportsTemperature: boolean
  minTemperature?: number
  maxTemperature?: number
  defaultTemperature?: number
  supportsMaxTokens: boolean
  minMaxTokens?: number
  maxMaxTokens?: number
  defaultMaxTokens?: number
  supportsSystemPrompt: boolean
}

export interface ImageParameterCapabilities {
  modes: ImageMode[]
  sizes: string[]
  aspectRatios: string[]
  qualities: string[]
  outputFormats?: Array<'webp' | 'png' | 'jpeg'>
  responseFormats?: Array<'b64_json'>
  reasoningStrengths?: Array<'low' | 'high'>
  minCount: number
  maxCount: number
  maxReferenceImages?: number
}

export interface VideoParameterCapabilities {
  minDurationSeconds: number
  maxDurationSeconds: number
  defaultDurationSeconds: number
  aspectRatios: string[]
  resolutions: string[]
  supportsInputAssets: boolean
  supportsExtend?: boolean
}

export interface VoiceParameterCapabilities {
  modes: VoiceMode[]
  supportsLanguage: boolean
  supportsDiarize: boolean
  supportsDelegatedModel: boolean
  sampleRates?: number[]
}

export interface SegmentParameterCapabilities {
  supportsTextPrompts: boolean
  supportsPoints: boolean
  supportsBoxes: boolean
  supportsFrameCount: boolean
  maxFrameCount?: number
}

export interface ModelParameterCapabilities {
  reasoning?: ReasoningParameterCapabilities
  image?: ImageParameterCapabilities
  video?: VideoParameterCapabilities
  voice?: VoiceParameterCapabilities
  segment?: SegmentParameterCapabilities
}

export interface ModelInfo {
  id: string
  name: string
  provider: 'meta'
  capability: ModelCapability
  studioMode?: StudioMode
  description: string
  contextWindow?: number
  maxOutputTokens?: number
  inputModalities: Modality[]
  outputModalities: Modality[]
  endpoints: string[]
  supportsReasoningEffort?: boolean
  supportedReasoningEfforts?: ReasoningEffort[]
  supportsStreaming?: boolean
  parameterCapabilities?: ModelParameterCapabilities
  pricing: ModelPricing
  source: 'builtin' | 'live' | 'merged'
  availableInApi: boolean
  isOpenWeight?: boolean
  license?: string
  architecture?: string
  deprecated?: boolean
  createdAt?: number
}

export interface ApiStatusInfo {
  ok: boolean
  status: string
  checkedAt: string
  message?: string
}

// ---------------------------------------------------------------------------
// Usage & Cost Ledger
// ---------------------------------------------------------------------------

export interface UsageMetrics {
  inputTokens?: number
  cachedInputTokens?: number
  outputTokens?: number
  reasoningTokens?: number
  webSearchQueries?: number
  imagesGenerated?: number
  videoSeconds?: number
  inputVideoSeconds?: number
  audioSeconds?: number
  audioMinutes?: number
  samImages?: number
  samVideoFrames?: number
}

export interface UsageLedgerEntry {
  id: string
  timestamp: string
  projectId: string | null
  projectName?: string | null
  runId: string
  modelId: string
  studioMode: StudioMode
  endpoint: string
  status: RunStatus
  durationMs?: number
  metrics: UsageMetrics
  costUsd: number
  inputAssetIds: string[]
  outputAssetIds: string[]
  note?: string
}

export interface UsageTotals {
  costUsd: number
  runCount: number
  inputTokens: number
  cachedInputTokens: number
  outputTokens: number
  reasoningTokens: number
  imagesGenerated: number
  videoSeconds: number
  audioMinutes: number
  samImages: number
  samVideoFrames: number
}

export interface ModelUsageBreakdown extends UsageTotals {
  modelId: string
  modelName: string
}

export interface MonthlyUsageBudget {
  monthKey: string
  trackedCostUsd: number
  costOffsetUsd: number
  effectiveCostUsd: number
  limitUsd: number | null
  percentUsed: number | null
  limitExceeded: boolean
}

export interface UpdateUsageBudgetRequest {
  currentMonthlyCostUsd?: number
  monthlyLimitUsd?: number | null
}

export interface UsageSummary {
  global: UsageTotals
  project: UsageTotals | null
  activeProjectId: string | null
  byModelGlobal: ModelUsageBreakdown[]
  byModelProject: ModelUsageBreakdown[]
  monthly: MonthlyUsageBudget
  updatedAt: string
}

// ---------------------------------------------------------------------------
// Modality Run Parameters & Requests
// ---------------------------------------------------------------------------

export interface ChatMessageInput {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ReasoningParams {
  endpoint?: ReasoningEndpoint
  reasoningEffort?: ReasoningEffort
  maxTokens?: number
  temperature?: number
  topP?: number
  seed?: number
  stop?: string | string[]
  responseFormat?: Record<string, unknown>
  tools?: Array<Record<string, unknown>>
  toolChoice?: string | Record<string, unknown>
  parallelToolCalls?: boolean
  previousResponseId?: string
  systemPrompt?: string
  history?: ChatMessageInput[]
}

export interface ImageParams {
  mode?: ImageMode
  size?: string
  aspectRatio?: string
  count?: number
  quality?: string
  outputFormat?: 'webp' | 'png' | 'jpeg'
  responseFormat?: 'b64_json'
  safetyIdentifier?: string
  reasoningStrength?: 'low' | 'high'
}

export interface VideoParams {
  mode?: 'generate' | 'extend'
  extendFromAssetId?: string
  durationSeconds?: number
  aspectRatio?: string
  resolution?: string
}

export interface VoiceParams {
  mode?: VoiceMode
  language?: string
  diarize?: boolean
  delegatedModelId?: string
  sampleRate?: number
}

export interface SegmentPointPrompt {
  x: number
  y: number
  /** 1 = foreground (include), 0 = background (exclude) */
  label: 0 | 1
}

export interface SegmentBoxPrompt {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface SegmentParams {
  textPrompts?: string[]
  points?: SegmentPointPrompt[]
  boxes?: SegmentBoxPrompt[]
  frameCount?: number
}

export interface PromptWithReasoningConfig {
  enabled: boolean
  modelId: string
  reasoningEffort?: ReasoningEffort
}

export interface RunRequest {
  runId?: string
  projectId: string
  studioMode: StudioMode
  modelId: string
  prompt: string
  inputAssetIds: string[]
  outputSubfolder?: string
  /** Optional base filename for outputs (sanitized; extension added automatically; deduped with -2, -3). */
  outputName?: string
  promptWithReasoning?: PromptWithReasoningConfig
  reasoning?: ReasoningParams
  image?: ImageParams
  video?: VideoParams
  voice?: VoiceParams
  segment?: SegmentParams
}

export interface RunRecord {
  id: string
  projectId: string
  studioMode: StudioMode
  modelId: string
  prompt: string
  refinedPrompt?: string
  promptReasoningModelId?: string
  promptReasoningUsage?: UsageMetrics
  promptReasoningCostUsd?: number
  status: RunStatus
  createdAt: string
  updatedAt: string
  completedAt?: string
  durationMs?: number
  inputAssetIds: string[]
  outputAssetIds: string[]
  outputSubfolder: string
  outputText?: string
  reasoningText?: string
  usage?: UsageMetrics
  costUsd?: number
  error?: IpcErrorPayload
  retryCount?: number
  remoteJobId?: string
  progress?: number
  endpoint?: string
}

export type RunStreamEventType =
  | 'status'
  | 'text_delta'
  | 'reasoning_delta'
  | 'prompt_refined'
  | 'retry'
  | 'progress'
  | 'output_asset'
  | 'usage'
  | 'completed'
  | 'error'
  | 'cancelled'
  | 'realtime_transcript'
  | 'realtime_audio'
  | 'realtime_state'
  | 'realtime_interrupted'
  | 'realtime_delegation'

export interface RunStreamEvent {
  runId: string
  projectId: string
  studioMode: StudioMode
  type: RunStreamEventType
  timestamp: string
  status?: RunStatus
  delta?: string
  reasoningDelta?: string
  refinedPrompt?: string
  promptReasoningModelId?: string
  promptReasoningUsage?: UsageMetrics
  promptReasoningCostUsd?: number
  progress?: number
  message?: string
  retryAttempt?: number
  retryAfterMs?: number
  asset?: AssetRef
  usage?: UsageMetrics
  costUsd?: number
  run?: RunRecord
  error?: IpcErrorPayload
  speaker?: string
  isFinal?: boolean
  audioBase64?: string
  mimeType?: string
  sessionId?: string
  delegationId?: string
  mixedChatId?: string
}

// ---------------------------------------------------------------------------
// Realtime Voice / ASR Session Types
// ---------------------------------------------------------------------------

export interface RealtimePreseededHistoryItem {
  role: 'user' | 'assistant' | 'developer'
  text?: string
  content?: Array<{ type: 'input_text' | 'text'; text: string }>
}

export interface RealtimeStartRequest {
  projectId: string
  sessionId?: string
  modelId: string
  mode: 'realtime_asr' | 'realtime_voice'
  language?: string
  delegatedModelId?: string
  outputSubfolder?: string
  sampleRate?: number
  instructions?: string
  mixedChatId?: string
  preseededHistory?: RealtimePreseededHistoryItem[]
  delegation?: boolean | { type: string }
  delegationInstructions?: string
}

export interface RealtimeStartResult {
  sessionId: string
  runId: string
  state: 'connecting' | 'connected'
}

export interface RealtimeSendRequest {
  sessionId: string
  type: 'audio_chunk' | 'text' | 'commit' | 'config' | 'cancel' | 'delegation_output'
  audioBase64?: string
  mimeType?: string
  text?: string
  delegationId?: string
  config?: Record<string, unknown>
}

export interface RealtimeStopRequest {
  sessionId: string
}

// ---------------------------------------------------------------------------
// Segmentation Output Helpers
// ---------------------------------------------------------------------------

export interface SegmentResultItem {
  label: string
  score?: number
  bbox?: [number, number, number, number]
  maskPolygon?: Array<[number, number]>
  maskBase64?: string
  frameIndex?: number
}

export interface SegmentationOutputPayload {
  modelId: string
  sourceAssetId?: string
  prompts: string[]
  segments: SegmentResultItem[]
  raw?: unknown
}

// ---------------------------------------------------------------------------
// App Settings
// ---------------------------------------------------------------------------

export interface CustomPromptEntry {
  content: string
  updatedAt: string
  baseVersion?: number
}

export interface AppSettings {
  theme: ThemeMode
  workspaceRootPath: string | null
  recentProjects: ProjectSummary[]
  activeProjectId: string | null
  defaultModelId: string
  defaultReasoningEffort: ReasoningEffort
  sidebarCollapsed: boolean
  inspectorCollapsed: boolean
  hideMixedRealtimeVoiceWarning?: boolean
  customPrompts?: Record<string, CustomPromptEntry>
}

export interface AppSettingsPatch {
  theme?: ThemeMode
  workspaceRootPath?: string | null
  activeProjectId?: string | null
  defaultModelId?: string
  defaultReasoningEffort?: ReasoningEffort
  sidebarCollapsed?: boolean
  inspectorCollapsed?: boolean
  hideMixedRealtimeVoiceWarning?: boolean
  customPrompts?: Record<string, CustomPromptEntry | null>
}

// ---------------------------------------------------------------------------
// App Updates (GitHub Releases)
// ---------------------------------------------------------------------------

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'up_to_date'
  | 'error'

export type UpdateMode = 'installer' | 'git' | 'external'

export interface UpdateStatus {
  state: UpdateState
  currentVersion: string
  latestVersion: string | null
  releaseName: string | null
  releaseNotes: string | null
  releaseUrl: string | null
  publishedAt: string | null
  downloadUrl: string | null
  assetName: string | null
  assetSize: number | null
  progressPercent: number | null
  statusMessage: string | null
  error: string | null
  updateMode: UpdateMode
  checkedAt: string | null
}

// ---------------------------------------------------------------------------
// Unified Mixed Spark Chat
// ---------------------------------------------------------------------------

export type MixedQuestionKind = 'single_select' | 'multi_select' | 'free_text'

export interface MixedQuestionOption {
  id: string
  label: string
  description?: string
}

export interface MixedInteractiveQuestion {
  id: string
  prompt: string
  kind: MixedQuestionKind
  options?: MixedQuestionOption[]
  allowCustomReply?: boolean
  required?: boolean
  placeholder?: string
}

export type MixedGenerationAction =
  | 'image_generate'
  | 'image_edit'
  | 'video_generate'
  | 'video_extend'
  | 'voice_transcribe'
  | 'segment'

export interface MixedGenerationCard {
  id: string
  runId?: string
  studioMode: 'image' | 'video' | 'voice' | 'segment'
  action: MixedGenerationAction
  modelId: string
  prompt: string
  inputAssetIds: string[]
  params?: Record<string, unknown>
  status: RunStatus
  progress?: number
  outputAssetIds: string[]
  costUsd?: number
  error?: IpcErrorPayload
  dependsOn?: string[]
  startedAt?: string
  completedAt?: string
}

export interface MixedChatMessage {
  id: string
  chatId: string
  role: 'user' | 'assistant' | 'system'
  createdAt: string
  text?: string
  reasoningText?: string
  modelId?: string
  attachmentAssetIds?: string[]
  questions?: MixedInteractiveQuestion[]
  questionAnswers?: Record<string, string | string[]>
  questionsAnswered?: boolean
  generations?: MixedGenerationCard[]
  status?: 'streaming' | 'completed' | 'failed' | 'cancelled'
  usage?: UsageMetrics
  costUsd?: number
  error?: IpcErrorPayload
}

export interface MixedChatSummary {
  id: string
  projectId: string
  title: string
  sparkModelId: string
  createdAt: string
  updatedAt: string
  messageCount: number
  lastMessagePreview: string
}

export interface MixedChatSession {
  id: string
  projectId: string
  title: string
  sparkModelId: string
  systemPrompt?: string
  createdAt: string
  updatedAt: string
  messages: MixedChatMessage[]
}

export type MixedChatEventType =
  | 'assistant_delta'
  | 'reasoning_delta'
  | 'questions_ready'
  | 'generation_added'
  | 'generation_update'
  | 'turn_completed'
  | 'turn_error'
  | 'chat_updated'

export interface MixedChatEvent {
  type: MixedChatEventType
  projectId: string
  chatId: string
  messageId?: string
  generationId?: string
  delta?: string
  questions?: MixedInteractiveQuestion[]
  generation?: MixedGenerationCard
  message?: MixedChatMessage
  summary?: MixedChatSummary
  error?: IpcErrorPayload
}
