import { randomUUID } from 'node:crypto'
import {
  BUILTIN_MODEL_CATALOG,
  clampRunRequestParamsForModel,
  DEFAULT_MODEL_BY_STUDIO,
  DEFAULT_SUBFOLDER_BY_STUDIO,
  getBuiltinModel
} from '@shared/modelCatalog'
import type {
  ApiStatusInfo,
  AssetRef,
  ConnectionTestResult,
  ModelInfo,
  RealtimeSendRequest,
  RealtimeStartRequest,
  RealtimeStartResult,
  RealtimeStopRequest,
  RunRecord,
  RunRequest,
  RunStreamEvent,
  UsageMetrics
} from '@shared/types'
import { isAbortError, MetaApiError, MetaHttpClient, type RetryInfo } from '../api/httpClient'
import { editImages, generateImages, generateVideoWithPolling } from '../api/mediaApi'
import { getApiStatus, syncModels, testConnection } from '../api/modelsApi'
import { type ResolvedInputAsset, runReasoning } from '../api/reasoningApi'
import { runSegmentation } from '../api/segmentApi'
import { RealtimeVoiceManager, transcribeBatch } from '../api/voiceApi'
import { buildMixedVoiceInstructions, buildMixedVoicePreseededHistory } from '../mixed/mixedChatOrchestrator'
import { MixedChatStore } from '../mixed/mixedChatStore'
import { calculateCostUsd } from '../pricing/costCalculator'
import {
  buildPromptRefinementSystemPrompt,
  isNonReasoningTarget,
  sanitizeRefinedPrompt
} from './promptRefiner'
import { redactSecrets } from '../security/redact'
import { type SecretVault, SecretVaultError } from '../security/secretVault'
import type { SettingsStore } from '../storage/settingsStore'
import { BudgetLimitExceededError, type UsageLedger } from '../storage/usageLedger'
import type { AssetManager } from '../workspace/assetManager'
import type { ProjectManager } from '../workspace/projectManager'

export interface RunOrchestratorDependencies {
  secretVault: SecretVault
  projectManager: ProjectManager
  assetManager: AssetManager
  usageLedger: UsageLedger
  settingsStore?: SettingsStore
  baseUrl?: string
  wsBaseUrl?: string
}

/** Uses the user's outputName (exact, deduped) when provided, else the default prefix. */
function outputNaming(
  request: RunRequest,
  fallbackPrefix: string,
  suffix?: string
): { filenamePrefix: string; exactName?: boolean } {
  const name = request.outputName?.trim()
  if (!name) return { filenamePrefix: fallbackPrefix }
  return { filenamePrefix: suffix ? `${name}-${suffix}` : name, exactName: true }
}

function buildPromptAssetMetadata(
  originalPrompt: string,
  record: Pick<RunRecord, 'refinedPrompt' | 'promptReasoningModelId'>
): {
  originalPrompt?: string
  enhancedPrompt?: string
  promptReasoningModelId?: string
} {
  const trimmedOriginal = originalPrompt.trim()
  const trimmedEnhanced = record.refinedPrompt?.trim()
  return {
    ...(trimmedOriginal ? { originalPrompt: trimmedOriginal } : {}),
    ...(trimmedEnhanced ? { enhancedPrompt: trimmedEnhanced } : {}),
    ...(record.promptReasoningModelId
      ? { promptReasoningModelId: record.promptReasoningModelId }
      : {})
  }
}

const MAX_RUNS_PER_PROJECT = 200

export class RunOrchestrator {
  readonly httpClient: MetaHttpClient
  readonly realtimeManager: RealtimeVoiceManager
  private readonly projectManager: ProjectManager
  private readonly assetManager: AssetManager
  private readonly usageLedger: UsageLedger
  private readonly settingsStore?: SettingsStore
  private readonly listeners = new Set<(event: RunStreamEvent) => void>()
  private readonly activeControllers = new Map<string, AbortController>()
  private readonly runsByProject = new Map<string, Map<string, RunRecord>>()
  private readonly realtimeRunMeta = new Map<
    string,
    { runId: string; projectId: string; modelId: string; outputSubfolder: string; mixedChatId?: string }
  >()
  private cachedModels = new Map<string, ModelInfo>()

  constructor(deps: RunOrchestratorDependencies) {
    this.projectManager = deps.projectManager
    this.assetManager = deps.assetManager
    this.usageLedger = deps.usageLedger
    this.settingsStore = deps.settingsStore
    this.httpClient = new MetaHttpClient({
      baseUrl: deps.baseUrl,
      secretProvider: deps.secretVault,
      redact: redactSecrets,
      beforeRequest: () => deps.usageLedger.assertWithinMonthlyBudget()
    })
    this.realtimeManager = new RealtimeVoiceManager(this.httpClient, deps.wsBaseUrl)
  }

  onStreamEvent(listener: (event: RunStreamEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(event: RunStreamEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch {
        // Ignore listener errors so one faulty consumer doesn't break runs.
      }
    }
  }

  private storeRun(record: RunRecord): RunRecord {
    let bucket = this.runsByProject.get(record.projectId)
    if (!bucket) {
      bucket = new Map<string, RunRecord>()
      this.runsByProject.set(record.projectId, bucket)
    }
    bucket.set(record.id, { ...record })
    if (bucket.size > MAX_RUNS_PER_PROJECT) {
      const oldestKey = bucket.keys().next().value
      if (oldestKey !== undefined && oldestKey !== record.id) {
        bucket.delete(oldestKey)
      }
    }
    return record
  }

  private getModelOverride(modelId: string): ModelInfo | undefined {
    const normalized = modelId.startsWith('meta/') ? modelId.slice(5) : modelId
    return this.cachedModels.get(normalized)
  }

  private toSafeErrorPayload(error: unknown): { code: MetaApiError['code']; message: string; statusCode?: number } {
    if (error instanceof SecretVaultError) {
      return {
        code: error.code,
        message: redactSecrets(error.message)
      }
    }
    if (error instanceof MetaApiError) {
      return error.toPayload()
    }
    if (isAbortError(error)) {
      return {
        code: 'CANCELLED',
        message: 'Request was cancelled.'
      }
    }
    if (
      error instanceof BudgetLimitExceededError ||
      (typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: unknown }).code === 'BUDGET_LIMIT_EXCEEDED')
    ) {
      return {
        code: 'BUDGET_LIMIT_EXCEEDED',
        message: redactSecrets(error instanceof Error ? error.message : String(error))
      }
    }
    const message = redactSecrets(error instanceof Error ? error.message : String(error))
    return {
      code: 'INTERNAL_ERROR',
      message
    }
  }

  private async resolveInputAssets(
    projectId: string,
    assetIds: string[]
  ): Promise<ResolvedInputAsset[]> {
    const resolved: ResolvedInputAsset[] = []
    for (const assetId of assetIds) {
      resolved.push(await this.assetManager.resolveAssetAbsolutePath(projectId, assetId))
    }
    return resolved
  }

  private async recordRunLedger(
    record: RunRecord,
    endpoint: string,
    metrics: UsageMetrics,
    costUsd: number,
    note?: string
  ): Promise<void> {
    const projectRoot = this.projectManager.getProjectRoot(record.projectId)
    const active = this.projectManager.getActiveProject()
    const projectName = active?.id === record.projectId ? active.name : undefined
    await this.usageLedger.recordUsage(
      {
        projectId: record.projectId,
        projectName,
        runId: record.id,
        modelId: record.modelId,
        studioMode: record.studioMode,
        endpoint,
        status: record.status,
        durationMs: record.durationMs,
        metrics,
        costUsd,
        inputAssetIds: record.inputAssetIds,
        outputAssetIds: record.outputAssetIds,
        note
      },
      projectRoot
    )
  }

  // -------------------------------------------------------------------------
  // Models & Health Helpers
  // -------------------------------------------------------------------------

  async getApiStatus(): Promise<ApiStatusInfo> {
    return getApiStatus(this.httpClient)
  }

  listModels(): ModelInfo[] {
    if (this.cachedModels.size === 0) {
      return [...BUILTIN_MODEL_CATALOG]
    }
    return Array.from(this.cachedModels.values())
  }

  async syncModels(): Promise<ModelInfo[]> {
    const models = await syncModels(this.httpClient)
    this.cachedModels.clear()
    for (const m of models) {
      this.cachedModels.set(m.id, m)
    }
    return models
  }

  async testConnection(): Promise<ConnectionTestResult> {
    return testConnection(this.httpClient)
  }

  // -------------------------------------------------------------------------
  // Run History & Cancellation
  // -------------------------------------------------------------------------

  listRuns(projectId: string): RunRecord[] {
    const bucket = this.runsByProject.get(projectId)
    if (!bucket) return []
    return Array.from(bucket.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  getRun(projectId: string, runId: string): RunRecord | null {
    return this.runsByProject.get(projectId)?.get(runId) ?? null
  }

  cancelRun(runId: string): boolean {
    const controller = this.activeControllers.get(runId)
    if (!controller) return false
    controller.abort()
    return true
  }

  cancelAll(): void {
    for (const controller of this.activeControllers.values()) {
      controller.abort()
    }
    this.activeControllers.clear()
    this.realtimeManager.stopAll()
  }

  // -------------------------------------------------------------------------
  // Unified Run Dispatch
  // -------------------------------------------------------------------------

  async executeRun(request: RunRequest): Promise<RunRecord> {
    const runId = request.runId || randomUUID()
    const now = new Date().toISOString()
    const outputSubfolder =
      request.outputSubfolder?.trim() || DEFAULT_SUBFOLDER_BY_STUDIO[request.studioMode]
    const startedAtMs = Date.now()

    const record: RunRecord = {
      id: runId,
      projectId: request.projectId,
      studioMode: request.studioMode,
      modelId: request.modelId,
      prompt: request.prompt,
      status: 'running',
      createdAt: now,
      updatedAt: now,
      inputAssetIds: [...request.inputAssetIds],
      outputAssetIds: [],
      outputSubfolder,
      retryCount: 0
    }
    this.storeRun(record)

    const controller = new AbortController()
    this.activeControllers.set(runId, controller)

    const emitBase = () => ({
      runId,
      projectId: request.projectId,
      studioMode: request.studioMode,
      timestamp: new Date().toISOString()
    })

    const onRetry = (info: RetryInfo) => {
      if (controller.signal.aborted) return
      record.status = 'retrying'
      record.retryCount = info.attempt
      record.updatedAt = new Date().toISOString()
      this.storeRun(record)
      this.emit({
        ...emitBase(),
        type: 'retry',
        status: 'retrying',
        retryAttempt: info.attempt,
        retryAfterMs: info.retryAfterMs,
        message: info.message
      })
    }

    this.emit({
      ...emitBase(),
      type: 'status',
      status: 'running',
      run: { ...record }
    })

    let endpoint = ''
    let usage: UsageMetrics = {}
    let reasoningCostUsd = 0

    try {
      await this.usageLedger.assertWithinMonthlyBudget()
      const inputAssets = await this.resolveInputAssets(request.projectId, request.inputAssetIds)

      const targetModel = this.getModelOverride(request.modelId) ?? getBuiltinModel(request.modelId)
      const normalizedRequest = clampRunRequestParamsForModel(request, targetModel)
      const shouldRefinePrompt =
        Boolean(normalizedRequest.promptWithReasoning?.enabled) &&
        normalizedRequest.prompt.trim().length > 0 &&
        isNonReasoningTarget(normalizedRequest.studioMode, targetModel)

      let effectivePrompt = normalizedRequest.prompt

      if (shouldRefinePrompt) {
        const reasoningModelId =
          normalizedRequest.promptWithReasoning?.modelId?.trim() || DEFAULT_MODEL_BY_STUDIO.reasoning
        const reasoningModel =
          this.getModelOverride(reasoningModelId) ?? getBuiltinModel(reasoningModelId)
        const clampedReasoningEffort = normalizedRequest.promptWithReasoning?.reasoningEffort
          ? clampRunRequestParamsForModel(
              {
                ...normalizedRequest,
                studioMode: 'reasoning',
                modelId: reasoningModelId,
                reasoning: { reasoningEffort: normalizedRequest.promptWithReasoning.reasoningEffort }
              },
              reasoningModel
            ).reasoning?.reasoningEffort
          : undefined
        const settings = this.settingsStore ? await this.settingsStore.get() : undefined
        const systemPrompt = buildPromptRefinementSystemPrompt({
          studioMode: normalizedRequest.studioMode,
          targetModelId: normalizedRequest.modelId,
          targetModel,
          request: normalizedRequest,
          inputAssetCount: inputAssets.length,
          inputAssetNames: inputAssets.map((item) => item.asset.filename),
          customPrompts: settings?.customPrompts
        })

        const reasoningResult = await runReasoning(this.httpClient, {
          modelId: reasoningModelId,
          prompt: normalizedRequest.prompt,
          params: {
            systemPrompt,
            reasoningEffort: clampedReasoningEffort
          },
          assets: inputAssets,
          signal: controller.signal,
          onRetry
        })

        const cleanedPrompt = sanitizeRefinedPrompt(reasoningResult.text)
        effectivePrompt = cleanedPrompt || normalizedRequest.prompt
        reasoningCostUsd = calculateCostUsd(
          reasoningModelId,
          reasoningResult.usage,
          this.getModelOverride(reasoningModelId)
        )

        record.refinedPrompt = effectivePrompt
        record.promptReasoningModelId = reasoningModelId
        record.promptReasoningUsage = reasoningResult.usage
        record.promptReasoningCostUsd = reasoningCostUsd
        record.updatedAt = new Date().toISOString()
        this.storeRun(record)

        this.emit({
          ...emitBase(),
          type: 'prompt_refined',
          refinedPrompt: effectivePrompt,
          promptReasoningModelId: reasoningModelId,
          promptReasoningUsage: reasoningResult.usage,
          promptReasoningCostUsd: reasoningCostUsd,
          message: `Refined prompt with ${reasoningModelId}`
        })

        const projectRoot = this.projectManager.getProjectRoot(record.projectId)
        const active = this.projectManager.getActiveProject()
        const projectName = active?.id === record.projectId ? active.name : undefined
        await this.usageLedger.recordUsage(
          {
            projectId: record.projectId,
            projectName,
            runId: record.id,
            modelId: reasoningModelId,
            studioMode: 'reasoning',
            endpoint: reasoningResult.endpoint,
            status: 'completed',
            metrics: reasoningResult.usage,
            costUsd: reasoningCostUsd,
            inputAssetIds: record.inputAssetIds,
            outputAssetIds: [],
            note: `Prompt refinement for ${request.studioMode} (${request.modelId})`
          },
          projectRoot
        )
      }

      if (request.studioMode === 'reasoning') {
        record.status = 'streaming'
        record.updatedAt = new Date().toISOString()
        this.storeRun(record)
        this.emit({
          ...emitBase(),
          type: 'status',
          status: 'streaming',
          run: { ...record }
        })

        let textAcc = ''
        let reasoningAcc = ''
        const result = await runReasoning(this.httpClient, {
          modelId: request.modelId,
          prompt: normalizedRequest.prompt,
          params: normalizedRequest.reasoning,
          assets: inputAssets,
          signal: controller.signal,
          onRetry,
          onTextDelta: (delta) => {
            if (record.status === 'retrying') {
              record.status = 'streaming'
              record.updatedAt = new Date().toISOString()
              this.storeRun(record)
            }
            textAcc += delta
            record.outputText = textAcc
            this.emit({
              ...emitBase(),
              type: 'text_delta',
              delta
            })
          },
          onReasoningDelta: (delta) => {
            if (record.status === 'retrying') {
              record.status = 'streaming'
              record.updatedAt = new Date().toISOString()
              this.storeRun(record)
            }
            reasoningAcc += delta
            record.reasoningText = reasoningAcc
            this.emit({
              ...emitBase(),
              type: 'reasoning_delta',
              reasoningDelta: delta
            })
          }
        })

        endpoint = result.endpoint
        usage = result.usage
        record.outputText = result.text
        record.reasoningText = result.reasoningText || undefined

        if (result.text.trim()) {
          const saved = await this.assetManager.saveOutputText({
            projectId: request.projectId,
            subfolder: outputSubfolder,
            extension: '.md',
            content: result.text,
            ...outputNaming(request, request.modelId),
            sourceRunId: runId,
            metadata: {
              modelId: request.modelId,
              prompt: normalizedRequest.prompt,
              ...buildPromptAssetMetadata(normalizedRequest.prompt, record)
            }
          })
          record.outputAssetIds.push(saved.id)
          this.emit({ ...emitBase(), type: 'output_asset', asset: saved })
        }
      } else if (request.studioMode === 'image') {
        const imageInputs = inputAssets.filter((item) => item.asset.modality === 'image')
        const useEdit = normalizedRequest.image?.mode === 'edit' || imageInputs.length > 0
        const result = useEdit
          ? await editImages(this.httpClient, {
              modelId: request.modelId,
              prompt: effectivePrompt,
              params: normalizedRequest.image,
              inputImages: imageInputs,
              signal: controller.signal,
              onRetry
            })
          : await generateImages(this.httpClient, {
              modelId: request.modelId,
              prompt: effectivePrompt,
              params: normalizedRequest.image,
              signal: controller.signal,
              onRetry
            })

        endpoint = result.endpoint
        usage = result.usage

        for (let i = 0; i < result.images.length; i++) {
          const img = result.images[i]
          const saved = await this.assetManager.saveOutputBinary({
            projectId: request.projectId,
            subfolder: outputSubfolder,
            extension: `.${img.extension}`,
            data: img.data,
            mimeType: img.mimeType,
            modality: 'image',
            ...outputNaming(request, `${request.modelId}-${i + 1}`),
            sourceRunId: runId,
            metadata: {
              modelId: request.modelId,
              prompt: img.revisedPrompt ?? effectivePrompt,
              ...buildPromptAssetMetadata(normalizedRequest.prompt, record)
            }
          })
          record.outputAssetIds.push(saved.id)
          this.emit({ ...emitBase(), type: 'output_asset', asset: saved })
        }
      } else if (request.studioMode === 'video') {
        record.status = 'polling'
        this.storeRun(record)

        const result = await generateVideoWithPolling(this.httpClient, {
          modelId: request.modelId,
          prompt: effectivePrompt,
          params: normalizedRequest.video,
          inputAssets,
          signal: controller.signal,
          onRetry,
          onJobCreated: (jobId) => {
            record.remoteJobId = jobId
            record.updatedAt = new Date().toISOString()
            this.storeRun(record)
          },
          onProgress: (info) => {
            record.status = 'polling'
            if (info.progress !== undefined) {
              record.progress = info.progress
            }
            record.updatedAt = new Date().toISOString()
            this.storeRun(record)
            this.emit({
              ...emitBase(),
              type: 'progress',
              status: 'polling',
              progress: info.progress,
              message: info.message
            })
          }
        })

        endpoint = result.endpoint
        usage = result.usage

        const saved = await this.assetManager.saveOutputBinary({
          projectId: request.projectId,
          subfolder: outputSubfolder,
          extension: '.mp4',
          data: result.videoBuffer,
          mimeType: result.mimeType,
          modality: 'video',
          ...outputNaming(request, request.modelId),
          sourceRunId: runId,
          metadata: {
            modelId: request.modelId,
            remoteVideoId: result.jobId,
            prompt: effectivePrompt,
            durationSec: result.durationSeconds,
            ...buildPromptAssetMetadata(normalizedRequest.prompt, record)
          }
        })
        record.outputAssetIds.push(saved.id)
        this.emit({ ...emitBase(), type: 'output_asset', asset: saved })
      } else if (request.studioMode === 'voice') {
        const audioInput = inputAssets.find((item) => item.asset.modality === 'audio')
        if (!audioInput) {
          throw new MetaApiError(
            'VALIDATION_ERROR',
            'Batch transcription requires an attached audio file.'
          )
        }

        const result = await transcribeBatch(this.httpClient, {
          modelId: request.modelId,
          audioAsset: audioInput,
          params: normalizedRequest.voice,
          signal: controller.signal,
          onRetry
        })

        endpoint = result.endpoint
        usage = result.usage
        record.outputText = result.text

        const savedText = await this.assetManager.saveOutputText({
          projectId: request.projectId,
          subfolder: outputSubfolder,
          extension: '.txt',
          content: result.text,
          mimeType: 'text/plain',
          modality: 'text',
          ...outputNaming(request, 'transcript'),
          sourceRunId: runId,
          metadata: {
            modelId: request.modelId,
            durationSec: result.durationSeconds,
            ...(normalizedRequest.prompt.trim()
              ? buildPromptAssetMetadata(normalizedRequest.prompt, record)
              : {})
          }
        })
        record.outputAssetIds.push(savedText.id)
        this.emit({ ...emitBase(), type: 'output_asset', asset: savedText })

        if (result.segments && result.segments.length > 0) {
          const savedJson = await this.assetManager.saveOutputText({
            projectId: request.projectId,
            subfolder: outputSubfolder,
            extension: '.json',
            content: JSON.stringify(result.raw, null, 2),
            mimeType: 'application/json',
            modality: 'json',
            ...outputNaming(request, 'transcript-segments', 'segments'),
            sourceRunId: runId,
            metadata: {
              modelId: request.modelId,
              durationSec: result.durationSeconds
            }
          })
          record.outputAssetIds.push(savedJson.id)
          this.emit({ ...emitBase(), type: 'output_asset', asset: savedJson })
        }
      } else if (request.studioMode === 'segment') {
        const mediaInput = inputAssets.find(
          (item) => item.asset.modality === 'image' || item.asset.modality === 'video'
        )
        if (!mediaInput) {
          throw new MetaApiError(
            'VALIDATION_ERROR',
            'Segmentation requires an attached image or video asset.'
          )
        }

        const result = await runSegmentation(this.httpClient, {
          modelId: request.modelId,
          prompt: effectivePrompt,
          params: normalizedRequest.segment,
          sourceAsset: mediaInput,
          signal: controller.signal,
          onRetry
        })

        endpoint = result.endpoint
        usage = result.usage

        const savedJson = await this.assetManager.saveOutputText({
          projectId: request.projectId,
          subfolder: outputSubfolder,
          extension: '.json',
          content: JSON.stringify(result.payload, null, 2),
          mimeType: 'application/json',
          modality: 'json',
          ...outputNaming(request, 'segmentation'),
          sourceRunId: runId,
          metadata: {
            modelId: request.modelId,
            prompt: effectivePrompt,
            ...buildPromptAssetMetadata(normalizedRequest.prompt, record)
          }
        })
        record.outputAssetIds.push(savedJson.id)
        this.emit({ ...emitBase(), type: 'output_asset', asset: savedJson })

        // Save any inline base64 masks returned by SAM 3.1 as PNG assets.
        for (let i = 0; i < result.payload.segments.length; i++) {
          const seg = result.payload.segments[i]
          if (!seg.maskBase64) continue
          const cleaned = seg.maskBase64.replace(/^data:image\/\w+;base64,/i, '')
          const maskAsset: AssetRef = await this.assetManager.saveOutputBinary({
            projectId: request.projectId,
            subfolder: outputSubfolder,
            extension: '.png',
            data: Buffer.from(cleaned, 'base64'),
            mimeType: 'image/png',
            modality: 'mask',
            ...outputNaming(request, `mask-${i + 1}`, `mask-${i + 1}`),
            sourceRunId: runId,
            metadata: {
              modelId: request.modelId,
              label: seg.label,
              ...buildPromptAssetMetadata(normalizedRequest.prompt, record)
            }
          })
          record.outputAssetIds.push(maskAsset.id)
          this.emit({ ...emitBase(), type: 'output_asset', asset: maskAsset })
        }
      }

      const durationMs = Math.max(0, Date.now() - startedAtMs)
      const mainCostUsd = calculateCostUsd(
        request.modelId,
        usage,
        this.getModelOverride(request.modelId)
      )
      const totalCostUsd = mainCostUsd + reasoningCostUsd

      record.status = 'completed'
      record.durationMs = durationMs
      record.completedAt = new Date().toISOString()
      record.updatedAt = record.completedAt
      record.usage = usage
      record.costUsd = totalCostUsd
      record.endpoint = endpoint
      record.progress = 100
      this.storeRun(record)

      this.emit({
        ...emitBase(),
        type: 'usage',
        usage,
        costUsd: totalCostUsd
      })
      await this.recordRunLedger(record, endpoint, usage, mainCostUsd)

      this.emit({
        ...emitBase(),
        type: 'completed',
        status: 'completed',
        usage,
        costUsd: totalCostUsd,
        run: { ...record }
      })
      return record
    } catch (error) {
      const safeError = this.toSafeErrorPayload(error)
      const durationMs = Math.max(0, Date.now() - startedAtMs)
      const isCancelled = safeError.code === 'CANCELLED'

      record.status = isCancelled ? 'cancelled' : 'failed'
      record.durationMs = durationMs
      record.completedAt = new Date().toISOString()
      record.updatedAt = record.completedAt
      record.error = isCancelled ? undefined : safeError
      record.endpoint = endpoint || undefined
      if (reasoningCostUsd > 0) {
        record.costUsd = reasoningCostUsd
      }
      this.storeRun(record)

      this.emit({
        ...emitBase(),
        type: isCancelled ? 'cancelled' : 'error',
        status: record.status,
        error: isCancelled ? undefined : safeError,
        message: safeError.message,
        run: { ...record }
      })
      return record
    } finally {
      this.activeControllers.delete(runId)
    }
  }

  // -------------------------------------------------------------------------
  // Realtime Voice / ASR Sessions
  // -------------------------------------------------------------------------

  async startRealtime(request: RealtimeStartRequest): Promise<RealtimeStartResult> {
    await this.usageLedger.assertWithinMonthlyBudget()
    const runId = randomUUID()
    const sessionId = request.sessionId || randomUUID()
    const outputSubfolder = request.outputSubfolder?.trim() || DEFAULT_SUBFOLDER_BY_STUDIO.voice
    const now = new Date().toISOString()

    let instructions = request.instructions?.trim() || undefined
    let preseededHistory = request.preseededHistory
    let delegation = request.delegation
    let delegationInstructions = request.delegationInstructions?.trim() || undefined
    if (request.mixedChatId) {
      const mixedStore = new MixedChatStore(this.projectManager)
      const mixedSession = await mixedStore.get(request.projectId, request.mixedChatId)
      const assets = await this.assetManager.listAssets(request.projectId).catch(() => [])
      instructions = buildMixedVoiceInstructions(mixedSession, assets, instructions)
      if (!preseededHistory && request.mode === 'realtime_voice') {
        const extracted = buildMixedVoicePreseededHistory(mixedSession)
        if (extracted.length > 0) {
          preseededHistory = extracted
        }
      }
      if (request.mode === 'realtime_voice') {
        delegation = delegation ?? { type: 'CLIENT' }
        delegationInstructions =
          delegationInstructions ||
          'Delegate to the Mixed Spark client whenever the user asks to generate or edit images, generate or extend videos, segment images or videos, perform deep multi-step reasoning/analysis, or work with project assets. Do NOT claim you cannot generate images or videos; delegate those requests to the client.'
      }
    }

    const effectiveRequest: RealtimeStartRequest = {
      ...request,
      sessionId,
      ...(instructions ? { instructions } : {}),
      ...(preseededHistory?.length ? { preseededHistory } : {}),
      ...(delegation ? { delegation } : {}),
      ...(delegationInstructions ? { delegationInstructions } : {})
    }

    const record: RunRecord = {
      id: runId,
      projectId: request.projectId,
      studioMode: 'voice',
      modelId: request.modelId,
      prompt: request.mode === 'realtime_voice' ? 'Realtime voice session' : 'Realtime ASR session',
      status: 'running',
      createdAt: now,
      updatedAt: now,
      inputAssetIds: [],
      outputAssetIds: [],
      outputSubfolder,
      endpoint: request.mode === 'realtime_voice' ? '/v1/voice/realtime' : '/v1/asr/realtime'
    }
    this.storeRun(record)

    const metaKey = sessionId
    this.realtimeRunMeta.set(metaKey, {
      runId,
      projectId: request.projectId,
      modelId: request.modelId,
      outputSubfolder,
      ...(request.mixedChatId ? { mixedChatId: request.mixedChatId } : {})
    })

    let result: RealtimeStartResult
    try {
      result = await this.realtimeManager.startSession(effectiveRequest, runId, outputSubfolder, {
        onState: (state, message) => {
          this.emit({
            runId,
            projectId: request.projectId,
            studioMode: 'voice',
            type: 'realtime_state',
            timestamp: new Date().toISOString(),
            sessionId,
            message,
            status: state === 'connected' ? 'streaming' : state === 'connecting' ? 'running' : 'completed'
          })
        },
        onTranscript: ({ text, speaker, isFinal }) => {
          this.emit({
            runId,
            projectId: request.projectId,
            studioMode: 'voice',
            type: 'realtime_transcript',
            timestamp: new Date().toISOString(),
            sessionId,
            delta: text,
            speaker,
            isFinal
          })
        },
        onAudio: ({ audioBase64, mimeType }) => {
          this.emit({
            runId,
            projectId: request.projectId,
            studioMode: 'voice',
            type: 'realtime_audio',
            timestamp: new Date().toISOString(),
            sessionId,
            audioBase64,
            mimeType
          })
        },
        onInterrupted: () => {
          this.emit({
            runId,
            projectId: request.projectId,
            studioMode: 'voice',
            type: 'realtime_interrupted',
            timestamp: new Date().toISOString(),
            sessionId
          })
        },
        onDelegation: (delegationId) => {
          this.emit({
            runId,
            projectId: request.projectId,
            studioMode: 'voice',
            type: 'realtime_delegation',
            timestamp: new Date().toISOString(),
            sessionId,
            delegationId,
            ...(request.mixedChatId ? { mixedChatId: request.mixedChatId } : {})
          })
        },
        onError: (err) => {
          const existing = this.getRun(request.projectId, runId)
          if (existing) {
            existing.status = 'failed'
            existing.error = err.toPayload()
            existing.updatedAt = new Date().toISOString()
            this.storeRun(existing)
          }
          this.emit({
            runId,
            projectId: request.projectId,
            studioMode: 'voice',
            type: 'error',
            timestamp: new Date().toISOString(),
            sessionId,
            error: err.toPayload(),
            message: err.message
          })
        },
        onClose: (summary) => {
          this.finalizeRealtimeRun(summary, metaKey).catch(() => {
            // Avoid unhandled rejections during WebSocket close teardown.
          })
        }
      })
    } catch (error) {
      this.realtimeRunMeta.delete(metaKey)
      throw error
    }

    if (result.sessionId !== metaKey && this.realtimeRunMeta.has(metaKey)) {
      const meta = this.realtimeRunMeta.get(metaKey)!
      this.realtimeRunMeta.delete(metaKey)
      this.realtimeRunMeta.set(result.sessionId, meta)
    }
    return result
  }

  private async finalizeRealtimeRun(
    summary: {
      sessionId: string
      runId: string
      durationSeconds: number
      transcript: string
      endpoint: string
    },
    metaKey?: string
  ): Promise<void> {
    const key = this.realtimeRunMeta.has(summary.sessionId) ? summary.sessionId : metaKey
    const meta = key ? this.realtimeRunMeta.get(key) : undefined
    if (key) {
      this.realtimeRunMeta.delete(key)
    }
    if (!meta) return

    const record = this.getRun(meta.projectId, meta.runId)
    if (!record) return

    const usage: UsageMetrics = {
      audioSeconds: summary.durationSeconds,
      audioMinutes: summary.durationSeconds / 60
    }
    const costUsd = calculateCostUsd(
      meta.modelId,
      usage,
      this.getModelOverride(meta.modelId)
    )

    if (summary.transcript.trim()) {
      try {
        const saved = await this.assetManager.saveOutputText({
          projectId: meta.projectId,
          subfolder: meta.outputSubfolder,
          extension: '.txt',
          content: summary.transcript,
          mimeType: 'text/plain',
          modality: 'text',
          filenamePrefix: 'realtime-transcript',
          sourceRunId: meta.runId,
          metadata: {
            modelId: meta.modelId,
            durationSec: summary.durationSeconds
          }
        })
        record.outputAssetIds.push(saved.id)
        this.emit({
          runId: meta.runId,
          projectId: meta.projectId,
          studioMode: 'voice',
          type: 'output_asset',
          timestamp: new Date().toISOString(),
          asset: saved
        })
      } catch {
        // Ignore save errors on session close
      }
    }

    if (record.status !== 'failed') {
      record.status = 'completed'
    }
    record.durationMs = Math.round(summary.durationSeconds * 1000)
    record.completedAt = new Date().toISOString()
    record.updatedAt = record.completedAt
    record.outputText = summary.transcript || undefined
    record.usage = usage
    record.costUsd = costUsd
    this.storeRun(record)

    try {
      await this.recordRunLedger(record, summary.endpoint, usage, costUsd, 'Realtime session')
    } catch {
      // Ignore ledger write errors on session close so 'completed' still emits.
    }
    if (record.status === 'completed') {
      this.emit({
        runId: meta.runId,
        projectId: meta.projectId,
        studioMode: 'voice',
        type: 'completed',
        timestamp: new Date().toISOString(),
        sessionId: summary.sessionId,
        status: 'completed',
        usage,
        costUsd,
        run: { ...record }
      })
    }
  }

  sendRealtime(request: RealtimeSendRequest): boolean {
    return this.realtimeManager.send(request)
  }

  stopRealtime(request: RealtimeStopRequest): boolean {
    return this.realtimeManager.stopSession(request.sessionId)
  }
}
