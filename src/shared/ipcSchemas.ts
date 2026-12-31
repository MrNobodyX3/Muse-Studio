import { z } from 'zod'

// ---------------------------------------------------------------------------
// Core Enum Schemas
// ---------------------------------------------------------------------------

export const StudioModeSchema = z.enum([
  'reasoning',
  'mixed',
  'image',
  'video',
  'voice',
  'segment'
])

export const ModelCapabilitySchema = z.enum([
  'reasoning',
  'image',
  'video',
  'voice_asr',
  'voice_realtime',
  'segmentation'
])

export const ModalitySchema = z.enum([
  'text',
  'image',
  'video',
  'audio',
  'pdf',
  'json',
  'mask'
])

export const ReasoningEffortSchema = z.enum([
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max'
])

export const ReasoningEndpointSchema = z.enum(['chat_completions', 'responses', 'messages'])

export const AssetKindSchema = z.enum(['reference', 'output'])

export const RunStatusSchema = z.enum([
  'queued',
  'running',
  'streaming',
  'polling',
  'retrying',
  'completed',
  'failed',
  'cancelled'
])

export const ThemeModeSchema = z.enum(['dark', 'light'])

export const ImageModeSchema = z.enum(['generate', 'edit'])

export const VoiceModeSchema = z.enum([
  'batch_transcribe',
  'realtime_asr',
  'realtime_voice'
])

export const IpcErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'KEY_MISSING',
  'KEY_CORRUPTED',
  'ENCRYPTION_UNAVAILABLE',
  'NOT_FOUND',
  'PATH_FORBIDDEN',
  'CONFLICT',
  'RATE_LIMITED',
  'BUDGET_LIMIT_EXCEEDED',
  'API_ERROR',
  'NETWORK_ERROR',
  'CANCELLED',
  'INTERNAL_ERROR'
])

export const IpcErrorPayloadSchema = z.object({
  code: IpcErrorCodeSchema,
  message: z.string(),
  statusCode: z.number().int().optional(),
  errorType: z.string().optional(),
  errorParam: z.string().optional(),
  errorCode: z.string().optional()
})

export function createIpcResultSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(true), data: dataSchema }),
    z.object({ ok: z.literal(false), error: IpcErrorPayloadSchema })
  ])
}

// ---------------------------------------------------------------------------
// Auth Schemas (Strict Write-Only — never includes key values in responses)
// ---------------------------------------------------------------------------

export const ApiKeyStateSchema = z.enum([
  'configured',
  'missing',
  'corrupted',
  'unavailable'
])

export const ApiKeyStatusSchema = z.object({
  configured: z.boolean(),
  state: ApiKeyStateSchema,
  updatedAt: z.string().nullable(),
  encryptionBackend: z.enum(['dpapi', 'none']),
  message: z.string().optional()
}).strict()

export const AuthReplaceKeyInputSchema = z.object({
  apiKey: z.string().trim().min(1, 'API key cannot be empty').max(4096)
})

export const ConnectionTestResultSchema = z.object({
  connected: z.boolean(),
  modelCount: z.number().int().nonnegative().optional(),
  latencyMs: z.number().nonnegative().optional(),
  message: z.string()
})

// ---------------------------------------------------------------------------
// Projects Schemas
// ---------------------------------------------------------------------------

export const ProjectMetadataSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  createdAt: z.string(),
  updatedAt: z.string(),
  defaultSubfolder: z.string().min(1).max(120),
  defaultModelId: z.string().min(1).max(120)
})

export const ProjectSummarySchema = ProjectMetadataSchema.extend({
  rootPath: z.string().min(1),
  lastOpenedAt: z.string(),
  exists: z.boolean(),
  assetCount: z.number().int().nonnegative().optional(),
  totalCostUsd: z.number().nonnegative().optional()
})

export const ProjectsOpenInputSchema = z.object({
  rootPath: z.string().trim().min(1).max(1024)
})

export const ProjectsCreateInputSchema = z.object({
  rootPath: z.string().trim().min(1).max(1024),
  name: z.string().trim().min(1).max(200).optional()
})

export const ProjectsRevealFolderInputSchema = z.object({
  projectId: z.string().min(1).optional()
}).optional()

export const ProjectsRemoveRecentInputSchema = z.object({
  projectId: z.string().min(1)
})

export const WorkspaceProjectItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  folderName: z.string().min(1).max(200),
  rootPath: z.string().min(1),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  lastOpenedAt: z.string().nullable().optional(),
  defaultSubfolder: z.string().min(1).max(120).optional(),
  defaultModelId: z.string().min(1).max(120).optional(),
  initialized: z.boolean(),
  exists: z.boolean(),
  assetCount: z.number().int().nonnegative().optional(),
  totalCostUsd: z.number().nonnegative().optional()
})

export const WorkspaceProjectsStateSchema = z.object({
  workspaceRootPath: z.string().nullable(),
  workspaceExists: z.boolean(),
  projects: z.array(WorkspaceProjectItemSchema),
  activeProject: ProjectSummarySchema.nullable()
})

export const ProjectsSetWorkspaceFolderInputSchema = z.object({
  rootPath: z.string().trim().min(1, 'Workspace folder path cannot be empty').max(1024)
})

export const ProjectsCreateInWorkspaceInputSchema = z.object({
  name: z.string().trim().min(1, 'Project name cannot be empty').max(200)
})

// ---------------------------------------------------------------------------
// Assets Schemas
// ---------------------------------------------------------------------------

export const AssetMetadataSchema = z.object({
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  durationSec: z.number().nonnegative().optional(),
  prompt: z.string().optional(),
  originalPrompt: z.string().optional(),
  enhancedPrompt: z.string().optional(),
  promptReasoningModelId: z.string().optional(),
  modelId: z.string().optional(),
  remoteVideoId: z.string().optional(),
  label: z.string().optional(),
  excerpt: z.string().optional(),
  frameCount: z.number().int().nonnegative().optional(),
  speakerCount: z.number().int().nonnegative().optional()
})

export const AssetRefSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  kind: AssetKindSchema,
  modality: ModalitySchema,
  filename: z.string().min(1),
  originalName: z.string().optional(),
  relativePath: z.string().min(1),
  subfolder: z.string().optional(),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().min(1),
  createdAt: z.string(),
  sourceRunId: z.string().optional(),
  promotedFromAssetId: z.string().optional(),
  url: z.string().min(1),
  metadata: AssetMetadataSchema.optional()
})

export const AssetsProjectInputSchema = z.object({
  projectId: z.string().min(1)
})

export const AssetsImportPathsInputSchema = z.object({
  projectId: z.string().min(1),
  paths: z.array(z.string().trim().min(1).max(1024)).min(1).max(100)
})

export const AssetsAddTextReferenceInputSchema = z.object({
  projectId: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  content: z.string().max(2_000_000)
})

export const AssetsAssetInputSchema = z.object({
  projectId: z.string().min(1),
  assetId: z.string().min(1)
})

export const RenameAssetRequestSchema = z.object({
  projectId: z.string().min(1),
  assetId: z.string().min(1),
  newName: z.string().trim().min(1).max(128)
})

export const AssetsCreateSubfolderInputSchema = z.object({
  projectId: z.string().min(1),
  subfolder: z.string().trim().min(1).max(100)
})

export const AssetTextContentSchema = z.object({
  assetId: z.string().min(1),
  filename: z.string().min(1),
  relativePath: z.string().min(1),
  content: z.string(),
  mimeType: z.string().min(1)
})

// ---------------------------------------------------------------------------
// Models & Pricing Schemas
// ---------------------------------------------------------------------------

export const PricingUnitTypeSchema = z.enum([
  'tokens',
  'image',
  'video_second',
  'audio_minute',
  'sam_image',
  'sam_video_frame',
  'free'
])

export const ModelPricingSchema = z.object({
  unitType: PricingUnitTypeSchema,
  inputPer1MTokens: z.number().nonnegative().optional(),
  cachedInputPer1MTokens: z.number().nonnegative().optional(),
  outputPer1MTokens: z.number().nonnegative().optional(),
  perImage: z.number().nonnegative().optional(),
  perVideoSecond: z.number().nonnegative().optional(),
  perAudioMinute: z.number().nonnegative().optional(),
  per1KSamImages: z.number().nonnegative().optional(),
  per1KSamVideoFrames: z.number().nonnegative().optional(),
  notes: z.string().optional()
})

export const ReasoningParameterCapabilitiesSchema = z.object({
  endpoints: z.array(ReasoningEndpointSchema),
  reasoningEfforts: z.array(ReasoningEffortSchema).optional(),
  defaultReasoningEffort: ReasoningEffortSchema.optional(),
  supportsTemperature: z.boolean(),
  minTemperature: z.number().optional(),
  maxTemperature: z.number().optional(),
  defaultTemperature: z.number().optional(),
  supportsMaxTokens: z.boolean(),
  minMaxTokens: z.number().int().positive().optional(),
  maxMaxTokens: z.number().int().positive().optional(),
  defaultMaxTokens: z.number().int().positive().optional(),
  supportsSystemPrompt: z.boolean()
})

export const ImageParameterCapabilitiesSchema = z.object({
  modes: z.array(ImageModeSchema),
  sizes: z.array(z.string()),
  aspectRatios: z.array(z.string()),
  qualities: z.array(z.string()),
  outputFormats: z.array(z.enum(['webp', 'png', 'jpeg'])).optional(),
  responseFormats: z.array(z.enum(['b64_json'])).optional(),
  reasoningStrengths: z.array(z.enum(['low', 'high'])).optional(),
  minCount: z.number().int().positive(),
  maxCount: z.number().int().positive(),
  maxReferenceImages: z.number().int().nonnegative().optional()
})

export const VideoParameterCapabilitiesSchema = z.object({
  minDurationSeconds: z.number().int().positive(),
  maxDurationSeconds: z.number().int().positive(),
  defaultDurationSeconds: z.number().int().positive(),
  aspectRatios: z.array(z.string()),
  resolutions: z.array(z.string()),
  supportsInputAssets: z.boolean(),
  supportsExtend: z.boolean().optional()
})

export const VoiceParameterCapabilitiesSchema = z.object({
  modes: z.array(VoiceModeSchema),
  supportsLanguage: z.boolean(),
  supportsDiarize: z.boolean(),
  supportsDelegatedModel: z.boolean(),
  sampleRates: z.array(z.number().int().positive()).optional()
})

export const SegmentParameterCapabilitiesSchema = z.object({
  supportsTextPrompts: z.boolean(),
  supportsPoints: z.boolean(),
  supportsBoxes: z.boolean(),
  supportsFrameCount: z.boolean(),
  maxFrameCount: z.number().int().positive().optional()
})

export const ModelParameterCapabilitiesSchema = z.object({
  reasoning: ReasoningParameterCapabilitiesSchema.optional(),
  image: ImageParameterCapabilitiesSchema.optional(),
  video: VideoParameterCapabilitiesSchema.optional(),
  voice: VoiceParameterCapabilitiesSchema.optional(),
  segment: SegmentParameterCapabilitiesSchema.optional()
})

export const ModelInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  provider: z.literal('meta'),
  capability: ModelCapabilitySchema,
  studioMode: StudioModeSchema.optional(),
  description: z.string(),
  contextWindow: z.number().int().positive().optional(),
  maxOutputTokens: z.number().int().positive().optional(),
  inputModalities: z.array(ModalitySchema),
  outputModalities: z.array(ModalitySchema),
  endpoints: z.array(z.string()),
  supportsReasoningEffort: z.boolean().optional(),
  supportedReasoningEfforts: z.array(ReasoningEffortSchema).optional(),
  supportsStreaming: z.boolean().optional(),
  parameterCapabilities: ModelParameterCapabilitiesSchema.optional(),
  pricing: ModelPricingSchema,
  source: z.enum(['builtin', 'live', 'merged']),
  availableInApi: z.boolean(),
  isOpenWeight: z.boolean().optional(),
  license: z.string().optional(),
  architecture: z.string().optional(),
  deprecated: z.boolean().optional(),
  createdAt: z.number().optional()
})

export const ApiStatusInfoSchema = z.object({
  ok: z.boolean(),
  status: z.string(),
  checkedAt: z.string(),
  message: z.string().optional()
})

// ---------------------------------------------------------------------------
// Usage & Ledger Schemas
// ---------------------------------------------------------------------------

export const UsageMetricsSchema = z.object({
  inputTokens: z.number().nonnegative().optional(),
  cachedInputTokens: z.number().nonnegative().optional(),
  outputTokens: z.number().nonnegative().optional(),
  reasoningTokens: z.number().nonnegative().optional(),
  webSearchQueries: z.number().nonnegative().optional(),
  imagesGenerated: z.number().nonnegative().optional(),
  videoSeconds: z.number().nonnegative().optional(),
  inputVideoSeconds: z.number().nonnegative().optional(),
  audioSeconds: z.number().nonnegative().optional(),
  audioMinutes: z.number().nonnegative().optional(),
  samImages: z.number().nonnegative().optional(),
  samVideoFrames: z.number().nonnegative().optional()
})

export const UsageLedgerEntrySchema = z.object({
  id: z.string().min(1),
  timestamp: z.string(),
  projectId: z.string().nullable(),
  projectName: z.string().nullable().optional(),
  runId: z.string().min(1),
  modelId: z.string().min(1),
  studioMode: StudioModeSchema,
  endpoint: z.string(),
  status: RunStatusSchema,
  durationMs: z.number().nonnegative().optional(),
  metrics: UsageMetricsSchema,
  costUsd: z.number().nonnegative(),
  inputAssetIds: z.array(z.string()),
  outputAssetIds: z.array(z.string()),
  note: z.string().optional()
})

export const UsageTotalsSchema = z.object({
  costUsd: z.number().nonnegative(),
  runCount: z.number().int().nonnegative(),
  inputTokens: z.number().nonnegative(),
  cachedInputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  reasoningTokens: z.number().nonnegative(),
  imagesGenerated: z.number().nonnegative(),
  videoSeconds: z.number().nonnegative(),
  audioMinutes: z.number().nonnegative(),
  samImages: z.number().nonnegative(),
  samVideoFrames: z.number().nonnegative()
})

export const ModelUsageBreakdownSchema = UsageTotalsSchema.extend({
  modelId: z.string().min(1),
  modelName: z.string().min(1)
})

export const MonthlyUsageBudgetSchema = z.object({
  monthKey: z.string().regex(/^\d{4}-\d{2}$/),
  trackedCostUsd: z.number().nonnegative(),
  costOffsetUsd: z.number().finite(),
  effectiveCostUsd: z.number().nonnegative(),
  limitUsd: z.number().positive().nullable(),
  percentUsed: z.number().nonnegative().nullable(),
  limitExceeded: z.boolean()
})

export const UsageSummarySchema = z.object({
  global: UsageTotalsSchema,
  project: UsageTotalsSchema.nullable(),
  activeProjectId: z.string().nullable(),
  byModelGlobal: z.array(ModelUsageBreakdownSchema),
  byModelProject: z.array(ModelUsageBreakdownSchema),
  monthly: MonthlyUsageBudgetSchema,
  updatedAt: z.string()
})

export const UpdateUsageBudgetRequestSchema = z.object({
  currentMonthlyCostUsd: z.number().finite().min(0).optional(),
  monthlyLimitUsd: z.number().finite().positive().nullable().optional()
})

export const UsageGetSummaryInputSchema = z.object({
  projectId: z.string().nullable().optional()
}).optional()

export const UsageListEntriesInputSchema = z.object({
  scope: z.enum(['project', 'global']).optional(),
  projectId: z.string().nullable().optional(),
  limit: z.number().int().min(1).max(1000).optional()
}).optional()

// ---------------------------------------------------------------------------
// Runs & Realtime Schemas
// ---------------------------------------------------------------------------

export const ChatMessageInputSchema = z.object({
  role: z.enum(['system', 'user', 'assistant']),
  content: z.string()
})

export const ReasoningParamsSchema = z.object({
  endpoint: ReasoningEndpointSchema.optional(),
  reasoningEffort: ReasoningEffortSchema.optional(),
  maxTokens: z.number().int().min(1).max(524_288).optional(),
  temperature: z.number().min(0).max(2).optional(),
  topP: z.number().min(0).max(1).optional(),
  seed: z.number().int().optional(),
  stop: z.union([z.string().max(256), z.array(z.string().max(256)).max(16)]).optional(),
  responseFormat: z.record(z.unknown()).optional(),
  tools: z.array(z.record(z.unknown())).max(128).optional(),
  toolChoice: z.union([z.string().max(64), z.record(z.unknown())]).optional(),
  parallelToolCalls: z.boolean().optional(),
  previousResponseId: z.string().min(1).max(256).optional(),
  systemPrompt: z.string().max(100_000).optional(),
  history: z.array(ChatMessageInputSchema).max(200).optional()
})

export const ImageParamsSchema = z.object({
  mode: ImageModeSchema.optional(),
  size: z.string().max(32).optional(),
  aspectRatio: z.string().max(16).optional(),
  count: z.number().int().min(1).max(10).optional(),
  quality: z.string().max(32).optional(),
  outputFormat: z.enum(['webp', 'png', 'jpeg']).optional(),
  responseFormat: z.enum(['b64_json']).optional(),
  safetyIdentifier: z.string().max(256).optional(),
  reasoningStrength: z.enum(['low', 'high']).optional()
})

export const VideoParamsSchema = z.object({
  mode: z.enum(['generate', 'extend']).optional(),
  extendFromAssetId: z.string().min(1).optional(),
  durationSeconds: z.number().int().min(4).max(30).optional(),
  aspectRatio: z.string().max(16).optional(),
  resolution: z.string().max(16).optional()
})

export const VoiceParamsSchema = z.object({
  mode: VoiceModeSchema.optional(),
  language: z.string().max(32).optional(),
  diarize: z.boolean().optional(),
  delegatedModelId: z.string().max(120).optional(),
  sampleRate: z.number().int().min(8000).max(48000).optional()
})

export const SegmentPointPromptSchema = z.object({
  x: z.number().nonnegative(),
  y: z.number().nonnegative(),
  label: z.union([z.literal(0), z.literal(1)])
})

export const SegmentBoxPromptSchema = z.object({
  x1: z.number().nonnegative(),
  y1: z.number().nonnegative(),
  x2: z.number().nonnegative(),
  y2: z.number().nonnegative()
})

export const SegmentParamsSchema = z.object({
  textPrompts: z.array(z.string().max(200)).max(50).optional(),
  points: z.array(SegmentPointPromptSchema).max(200).optional(),
  boxes: z.array(SegmentBoxPromptSchema).max(50).optional(),
  frameCount: z.number().int().min(1).max(10_000).optional()
})

export const PromptWithReasoningConfigSchema = z.object({
  enabled: z.boolean(),
  modelId: z.string().trim().min(1).max(128),
  reasoningEffort: ReasoningEffortSchema.optional()
})

export const RunRequestSchema = z.object({
  runId: z.string().min(1).max(128).optional(),
  projectId: z.string().min(1),
  studioMode: StudioModeSchema,
  modelId: z.string().trim().min(1).max(128),
  prompt: z.string().max(500_000),
  inputAssetIds: z.array(z.string().min(1)).max(50),
  outputSubfolder: z.string().trim().min(1).max(100).optional(),
  outputName: z.string().trim().min(1).max(128).optional(),
  promptWithReasoning: PromptWithReasoningConfigSchema.optional(),
  reasoning: ReasoningParamsSchema.optional(),
  image: ImageParamsSchema.optional(),
  video: VideoParamsSchema.optional(),
  voice: VoiceParamsSchema.optional(),
  segment: SegmentParamsSchema.optional()
})

export const RunRecordSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  studioMode: StudioModeSchema,
  modelId: z.string().min(1),
  prompt: z.string(),
  refinedPrompt: z.string().optional(),
  promptReasoningModelId: z.string().optional(),
  promptReasoningUsage: UsageMetricsSchema.optional(),
  promptReasoningCostUsd: z.number().nonnegative().optional(),
  status: RunStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  completedAt: z.string().optional(),
  durationMs: z.number().nonnegative().optional(),
  inputAssetIds: z.array(z.string()),
  outputAssetIds: z.array(z.string()),
  outputSubfolder: z.string(),
  outputText: z.string().optional(),
  reasoningText: z.string().optional(),
  usage: UsageMetricsSchema.optional(),
  costUsd: z.number().nonnegative().optional(),
  error: IpcErrorPayloadSchema.optional(),
  retryCount: z.number().int().nonnegative().optional(),
  remoteJobId: z.string().optional(),
  progress: z.number().min(0).max(100).optional(),
  endpoint: z.string().optional()
})

export const RunsCancelInputSchema = z.object({
  runId: z.string().min(1)
})

export const RunsListInputSchema = z.object({
  projectId: z.string().min(1)
})

export const RunsGetInputSchema = z.object({
  projectId: z.string().min(1),
  runId: z.string().min(1)
})

const SafeChatIdSchema = z
  .string()
  .min(1)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid chat ID')

export const RealtimeStartRequestSchema = z.object({
  projectId: z.string().min(1),
  sessionId: z.string().min(1).max(128).optional(),
  modelId: z.string().trim().min(1).max(128),
  mode: z.enum(['realtime_asr', 'realtime_voice']),
  language: z.string().max(32).optional(),
  delegatedModelId: z.string().max(120).optional(),
  outputSubfolder: z.string().trim().min(1).max(100).optional(),
  sampleRate: z.number().int().min(8000).max(48000).optional(),
  instructions: z.string().max(100_000).optional(),
  mixedChatId: SafeChatIdSchema.optional()
})

export const RealtimeSendRequestSchema = z.object({
  sessionId: z.string().min(1).max(128),
  type: z.enum(['audio_chunk', 'text', 'commit', 'config', 'cancel']),
  audioBase64: z.string().max(10_000_000).optional(),
  mimeType: z.string().max(64).optional(),
  text: z.string().max(100_000).optional(),
  config: z.record(z.unknown()).optional()
})

export const RealtimeStopRequestSchema = z.object({
  sessionId: z.string().min(1).max(128)
})

// ---------------------------------------------------------------------------
// Settings Schemas
// ---------------------------------------------------------------------------

export const CustomPromptEntrySchema = z.object({
  content: z.string().trim().min(1, 'Prompt content cannot be empty').max(64_000),
  updatedAt: z.string(),
  baseVersion: z.number().int().positive().optional()
})

export const InternalPromptIdSchema = z.enum([
  'prompt-refiner-image',
  'prompt-refiner-video',
  'prompt-refiner-segment',
  'prompt-refiner-voice',
  'mixed-spark'
])

export const PromptsSetCustomInputSchema = z.object({
  id: InternalPromptIdSchema,
  content: z.string().trim().min(1, 'Prompt content cannot be empty').max(64_000),
  baseVersion: z.number().int().positive().optional()
})

export const PromptsResetInputSchema = z.object({
  id: InternalPromptIdSchema
})

export const AppSettingsSchema = z.object({
  theme: ThemeModeSchema,
  workspaceRootPath: z.string().nullable().default(null),
  recentProjects: z.array(ProjectSummarySchema),
  activeProjectId: z.string().nullable(),
  defaultModelId: z.string().min(1),
  defaultReasoningEffort: ReasoningEffortSchema,
  sidebarCollapsed: z.boolean(),
  inspectorCollapsed: z.boolean(),
  hideMixedRealtimeVoiceWarning: z.boolean().optional().default(false),
  customPrompts: z.record(z.string().min(1), CustomPromptEntrySchema).optional()
})

export const AppSettingsPatchSchema = z.object({
  theme: ThemeModeSchema.optional(),
  workspaceRootPath: z.string().nullable().optional(),
  activeProjectId: z.string().nullable().optional(),
  defaultModelId: z.string().trim().min(1).max(128).optional(),
  defaultReasoningEffort: ReasoningEffortSchema.optional(),
  sidebarCollapsed: z.boolean().optional(),
  inspectorCollapsed: z.boolean().optional(),
  hideMixedRealtimeVoiceWarning: z.boolean().optional(),
  customPrompts: z.record(z.string().min(1), CustomPromptEntrySchema.nullable()).optional()
})

// ---------------------------------------------------------------------------
// App Updates Schemas
// ---------------------------------------------------------------------------

export const UpdateStateSchema = z.enum([
  'idle',
  'checking',
  'available',
  'downloading',
  'installing',
  'up_to_date',
  'error'
])

export const UpdateModeSchema = z.enum(['installer', 'git', 'external'])

export const UpdateStatusSchema = z.object({
  state: UpdateStateSchema,
  currentVersion: z.string(),
  latestVersion: z.string().nullable(),
  releaseName: z.string().nullable(),
  releaseNotes: z.string().nullable(),
  releaseUrl: z.string().nullable(),
  publishedAt: z.string().nullable(),
  downloadUrl: z.string().nullable(),
  assetName: z.string().nullable(),
  assetSize: z.number().int().nonnegative().nullable(),
  progressPercent: z.number().min(0).max(100).nullable(),
  statusMessage: z.string().nullable(),
  error: z.string().nullable(),
  updateMode: UpdateModeSchema,
  checkedAt: z.string().nullable()
})

// ---------------------------------------------------------------------------
// Unified Mixed Spark Chat Schemas
// ---------------------------------------------------------------------------

export const MixedQuestionKindSchema = z.enum(['single_select', 'multi_select', 'free_text'])

export const MixedQuestionOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional()
})

export const MixedInteractiveQuestionSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  kind: MixedQuestionKindSchema,
  options: z.array(MixedQuestionOptionSchema).optional(),
  allowCustomReply: z.boolean().optional(),
  required: z.boolean().optional(),
  placeholder: z.string().optional()
})

export const MixedGenerationActionSchema = z.enum([
  'image_generate',
  'image_edit',
  'video_generate',
  'video_extend',
  'voice_transcribe',
  'segment'
])

export const MixedGenerationCardSchema = z.object({
  id: z.string().min(1),
  runId: z.string().min(1).optional(),
  studioMode: z.enum(['image', 'video', 'voice', 'segment']),
  action: MixedGenerationActionSchema,
  modelId: z.string().min(1),
  prompt: z.string(),
  inputAssetIds: z.array(z.string()),
  params: z.record(z.unknown()).optional(),
  status: RunStatusSchema,
  progress: z.number().min(0).max(100).optional(),
  outputAssetIds: z.array(z.string()),
  costUsd: z.number().nonnegative().optional(),
  error: IpcErrorPayloadSchema.optional(),
  dependsOn: z.array(z.string()).optional(),
  startedAt: z.string().optional(),
  completedAt: z.string().optional()
})

export const MixedChatMessageSchema = z.object({
  id: z.string().min(1),
  chatId: z.string().min(1),
  role: z.enum(['user', 'assistant', 'system']),
  createdAt: z.string(),
  text: z.string().optional(),
  reasoningText: z.string().optional(),
  modelId: z.string().optional(),
  attachmentAssetIds: z.array(z.string()).optional(),
  questions: z.array(MixedInteractiveQuestionSchema).optional(),
  questionAnswers: z.record(z.union([z.string(), z.array(z.string())])).optional(),
  questionsAnswered: z.boolean().optional(),
  generations: z.array(MixedGenerationCardSchema).optional(),
  status: z.enum(['streaming', 'completed', 'failed', 'cancelled']).optional(),
  usage: UsageMetricsSchema.optional(),
  costUsd: z.number().nonnegative().optional(),
  error: IpcErrorPayloadSchema.optional()
})

export const MixedChatSummarySchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().min(1),
  sparkModelId: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  messageCount: z.number().int().nonnegative(),
  lastMessagePreview: z.string()
})

export const MixedChatSessionSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().min(1),
  sparkModelId: z.string().min(1),
  systemPrompt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  messages: z.array(MixedChatMessageSchema)
})

export const MuseActionsBlockSchema = z.object({
  questions: z.array(MixedInteractiveQuestionSchema).optional(),
  generations: z
    .array(
      z.object({
        id: z.string().min(1),
        action: MixedGenerationActionSchema,
        modelId: z.string().min(1).optional(),
        prompt: z.string(),
        inputAssetIds: z.array(z.string()).optional(),
        params: z.record(z.unknown()).optional(),
        dependsOn: z.array(z.string()).optional()
      })
    )
    .optional()
})

const SafeProjectIdSchema = z.string().trim().min(1).max(128)

const MixedAnswersSchema = z.record(
  z.string().min(1).max(128),
  z.union([z.string().max(10_000), z.array(z.string().max(1_000)).max(50)])
).refine((obj) => Object.keys(obj).length <= 50, {
  message: 'Too many answer entries'
})

export const MixedChatListInputSchema = z.object({
  projectId: SafeProjectIdSchema
})

export const MixedChatGetInputSchema = z.object({
  projectId: SafeProjectIdSchema,
  chatId: SafeChatIdSchema
})

export const MixedChatCreateInputSchema = z.object({
  projectId: SafeProjectIdSchema,
  title: z.string().trim().min(1).max(200).optional(),
  sparkModelId: z.string().trim().min(1).max(128).optional(),
  systemPrompt: z.string().max(100_000).optional()
})

export const MixedChatRenameInputSchema = z.object({
  projectId: SafeProjectIdSchema,
  chatId: SafeChatIdSchema,
  title: z.string().trim().min(1).max(200)
})

export const MixedChatDeleteInputSchema = z.object({
  projectId: SafeProjectIdSchema,
  chatId: SafeChatIdSchema
})

export const MixedChatSendInputSchema = z.object({
  projectId: SafeProjectIdSchema,
  chatId: SafeChatIdSchema,
  text: z.string().max(500_000),
  attachmentAssetIds: z.array(z.string().min(1)).max(50).optional(),
  sparkModelId: z.string().trim().min(1).max(128).optional(),
  reasoningEffort: ReasoningEffortSchema.optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(524_288).optional()
})

export const MixedChatAnswerInputSchema = z.object({
  projectId: SafeProjectIdSchema,
  chatId: SafeChatIdSchema,
  messageId: z.string().min(1).max(128),
  answers: MixedAnswersSchema,
  sparkModelId: z.string().trim().min(1).max(128).optional(),
  reasoningEffort: ReasoningEffortSchema.optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(524_288).optional()
})

export const MixedChatRetryGenInputSchema = z.object({
  projectId: SafeProjectIdSchema,
  chatId: SafeChatIdSchema,
  messageId: z.string().min(1).max(128),
  generationId: z.string().min(1).max(128)
})

export const MixedChatCancelInputSchema = z.object({
  projectId: SafeProjectIdSchema,
  chatId: SafeChatIdSchema
})

export const MixedChatAppendVoiceTurnInputSchema = z.object({
  projectId: SafeProjectIdSchema,
  chatId: SafeChatIdSchema,
  role: z.enum(['user', 'assistant']),
  text: z.string().trim().min(1).max(100_000),
  modelId: z.string().trim().min(1).max(128).optional()
})
