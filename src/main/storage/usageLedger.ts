import { randomUUID } from 'crypto'
import path from 'path'
import { z } from 'zod'
import { UsageLedgerEntrySchema, UsageTotalsSchema } from '../../shared/ipcSchemas'
import { getBuiltinModel } from '../../shared/modelCatalog'
import type {
  ModelUsageBreakdown,
  MonthlyUsageBudget,
  UpdateUsageBudgetRequest,
  UsageLedgerEntry,
  UsageMetrics,
  UsageSummary,
  UsageTotals
} from '../../shared/types'
import { readJsonFile, updateJsonAtomic } from './atomicJson'

const MAX_GLOBAL_ENTRIES = 2000

export class BudgetLimitExceededError extends Error {
  readonly code = 'BUDGET_LIMIT_EXCEEDED' as const
  readonly effectiveCostUsd: number
  readonly limitUsd: number
  readonly percentUsed: number

  constructor(effectiveCostUsd: number, limitUsd: number, percentUsed: number, message?: string) {
    super(
      message ??
        `API call blocked: estimated monthly spend ($${effectiveCostUsd.toFixed(2)}) has reached or exceeded your local app limit ($${limitUsd.toFixed(2)}, ${percentUsed.toFixed(1)}%). This is a local app-side guard only, not a Meta API restriction. Raise or clear the limit in Usage, or configure hard server-side spend limits on dev.meta.ai.`
    )
    this.name = 'BudgetLimitExceededError'
    this.effectiveCostUsd = effectiveCostUsd
    this.limitUsd = limitUsd
    this.percentUsed = percentUsed
  }
}

const ProjectUsageBucketSchema = z.object({
  projectName: z.string().nullable().optional(),
  totals: UsageTotalsSchema,
  byModel: z.record(UsageTotalsSchema)
})

const MonthlyOffsetSchema = z.object({
  monthKey: z.string().regex(/^\d{4}-\d{2}$/),
  offsetUsd: z.number().finite()
})

const GlobalUsageDataSchema = z.object({
  version: z.literal(1),
  updatedAt: z.string(),
  global: UsageTotalsSchema,
  byModelGlobal: z.record(UsageTotalsSchema),
  projects: z.record(ProjectUsageBucketSchema),
  entries: z.array(UsageLedgerEntrySchema),
  monthlyLimitUsd: z.number().finite().positive().nullable().optional(),
  monthlyOffset: MonthlyOffsetSchema.nullable().optional(),
  monthlyTotalsUsd: z.record(z.number().finite().nonnegative()).optional()
})

export interface MonthlyOffset {
  monthKey: string
  offsetUsd: number
}

export interface ProjectUsageBucket {
  projectName?: string | null
  totals: UsageTotals
  byModel: Record<string, UsageTotals>
}

export interface GlobalUsageData {
  version: 1
  updatedAt: string
  global: UsageTotals
  byModelGlobal: Record<string, UsageTotals>
  projects: Record<string, ProjectUsageBucket>
  entries: UsageLedgerEntry[]
  monthlyLimitUsd?: number | null
  monthlyOffset?: MonthlyOffset | null
  monthlyTotalsUsd?: Record<string, number>
}

export function emptyUsageTotals(): UsageTotals {
  return {
    costUsd: 0,
    runCount: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    imagesGenerated: 0,
    videoSeconds: 0,
    audioMinutes: 0,
    samImages: 0,
    samVideoFrames: 0
  }
}

function createEmptyGlobalData(): GlobalUsageData {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    global: emptyUsageTotals(),
    byModelGlobal: {},
    projects: {},
    entries: [],
    monthlyLimitUsd: null,
    monthlyOffset: null
  }
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

export function getLocalMonthKey(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

function computeTrackedCostForMonth(entries: UsageLedgerEntry[], monthKey: string): number {
  let sum = 0
  for (const entry of entries) {
    const parsed = new Date(entry.timestamp)
    if (Number.isNaN(parsed.getTime())) continue
    if (getLocalMonthKey(parsed) === monthKey) {
      sum += Math.max(0, entry.costUsd)
    }
  }
  return roundUsd(sum)
}

function buildMonthlyBudget(globalData: GlobalUsageData, nowDate: Date): MonthlyUsageBudget {
  const monthKey = getLocalMonthKey(nowDate)
  const trackedCostUsd =
    globalData.monthlyTotalsUsd && typeof globalData.monthlyTotalsUsd[monthKey] === 'number'
      ? roundUsd(globalData.monthlyTotalsUsd[monthKey])
      : computeTrackedCostForMonth(globalData.entries, monthKey)
  const costOffsetUsd =
    globalData.monthlyOffset && globalData.monthlyOffset.monthKey === monthKey
      ? roundUsd(globalData.monthlyOffset.offsetUsd)
      : 0
  const effectiveCostUsd = roundUsd(Math.max(0, trackedCostUsd + costOffsetUsd))
  const limitUsd =
    typeof globalData.monthlyLimitUsd === 'number' && globalData.monthlyLimitUsd > 0
      ? roundUsd(globalData.monthlyLimitUsd)
      : null
  const percentUsed =
    limitUsd !== null && limitUsd > 0
      ? Math.round((effectiveCostUsd / limitUsd) * 1000) / 10
      : null
  const limitExceeded = limitUsd !== null && limitUsd > 0 && effectiveCostUsd >= limitUsd

  return {
    monthKey,
    trackedCostUsd,
    costOffsetUsd,
    effectiveCostUsd,
    limitUsd,
    percentUsed,
    limitExceeded
  }
}

function accumulateTotals(
  target: UsageTotals,
  metrics: UsageMetrics,
  costUsd: number
): UsageTotals {
  const audioMinutes =
    metrics.audioMinutes ?? (metrics.audioSeconds !== undefined ? metrics.audioSeconds / 60 : 0)
  const videoSeconds = (metrics.videoSeconds ?? 0) + (metrics.inputVideoSeconds ?? 0)

  return {
    costUsd: roundUsd(target.costUsd + Math.max(0, costUsd)),
    runCount: target.runCount + 1,
    inputTokens: target.inputTokens + (metrics.inputTokens ?? 0),
    cachedInputTokens: target.cachedInputTokens + (metrics.cachedInputTokens ?? 0),
    outputTokens: target.outputTokens + (metrics.outputTokens ?? 0),
    reasoningTokens: target.reasoningTokens + (metrics.reasoningTokens ?? 0),
    imagesGenerated: target.imagesGenerated + (metrics.imagesGenerated ?? 0),
    videoSeconds: target.videoSeconds + videoSeconds,
    audioMinutes: target.audioMinutes + audioMinutes,
    samImages: target.samImages + (metrics.samImages ?? 0),
    samVideoFrames: target.samVideoFrames + (metrics.samVideoFrames ?? 0)
  }
}

function mapByModelToBreakdown(byModel: Record<string, UsageTotals>): ModelUsageBreakdown[] {
  return Object.entries(byModel)
    .map(([modelId, totals]) => ({
      modelId,
      modelName: getBuiltinModel(modelId)?.name ?? modelId,
      ...totals
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.runCount - a.runCount)
}

function aggregateProjectEntries(entries: UsageLedgerEntry[]): {
  totals: UsageTotals
  byModel: Record<string, UsageTotals>
} {
  let totals = emptyUsageTotals()
  const byModel: Record<string, UsageTotals> = {}
  for (const entry of entries) {
    totals = accumulateTotals(totals, entry.metrics, entry.costUsd)
    byModel[entry.modelId] = accumulateTotals(
      byModel[entry.modelId] ?? emptyUsageTotals(),
      entry.metrics,
      entry.costUsd
    )
  }
  return { totals, byModel }
}

const ProjectLedgerArraySchema = z.array(UsageLedgerEntrySchema)

export type UsageEntryInput = Omit<UsageLedgerEntry, 'id' | 'timestamp'> & {
  id?: string
  timestamp?: string
}

export interface UsageLedgerOptions {
  userDataPath?: string
  resolveProjectRoot?: (projectId: string) => string | null
  now?: () => Date
}

/**
 * Dual-scope atomic usage & cost ledger:
 * - Per-project authoritative log: `<projectRoot>/.muse/ledger.json`
 * - App-global rollups & history: `<userData>/usage-global.json`
 */
export class UsageLedger {
  private readonly userDataPathOverride?: string
  private cachedUserDataPath?: string
  private resolveProjectRoot?: (projectId: string) => string | null
  private readonly now: () => Date
  private readonly listeners = new Set<(summary: UsageSummary) => void>()
  private cachedGlobalData: { path: string; data: GlobalUsageData } | null = null

  private async loadGlobalData(): Promise<GlobalUsageData> {
    const globalPath = await this.getGlobalPath()
    if (this.cachedGlobalData && this.cachedGlobalData.path === globalPath) {
      return this.cachedGlobalData.data
    }
    const data = await readJsonFile<GlobalUsageData>(
      globalPath,
      createEmptyGlobalData(),
      GlobalUsageDataSchema
    )
    this.cachedGlobalData = { path: globalPath, data }
    return data
  }

  constructor(options: UsageLedgerOptions = {}) {
    this.userDataPathOverride = options.userDataPath
    this.resolveProjectRoot = options.resolveProjectRoot
    this.now = options.now ?? (() => new Date())
  }

  setProjectRootResolver(resolver: (projectId: string) => string | null): void {
    this.resolveProjectRoot = resolver
  }

  private async getGlobalPath(): Promise<string> {
    if (this.userDataPathOverride) {
      return path.join(this.userDataPathOverride, 'usage-global.json')
    }
    if (!this.cachedUserDataPath) {
      const electron = await import('electron')
      this.cachedUserDataPath = electron.app.getPath('userData')
    }
    return path.join(this.cachedUserDataPath, 'usage-global.json')
  }

  private getProjectLedgerPath(projectRoot: string): string {
    return path.join(projectRoot, '.muse', 'ledger.json')
  }

  private emit(summary: UsageSummary): void {
    for (const listener of this.listeners) {
      try {
        listener(summary)
      } catch {
        // Ignore listener errors
      }
    }
  }

  onUpdated(listener: (summary: UsageSummary) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * Appends a usage entry to both the project ledger (if available) and global rollups.
   * Emits `usage:updated` with the latest summary.
   */
  async recordUsage(
    entryInput: UsageEntryInput,
    projectRootOverride?: string | null
  ): Promise<{ entry: UsageLedgerEntry; summary: UsageSummary }> {
    const nowDate = this.now()
    const nowIso = nowDate.toISOString()
    const entry: UsageLedgerEntry = {
      ...entryInput,
      id: entryInput.id ?? randomUUID(),
      timestamp: entryInput.timestamp ?? nowIso,
      costUsd: roundUsd(Math.max(0, entryInput.costUsd))
    }

    const projectRoot =
      projectRootOverride ??
      (entry.projectId && this.resolveProjectRoot
        ? this.resolveProjectRoot(entry.projectId)
        : null)

    if (projectRoot) {
      const ledgerPath = this.getProjectLedgerPath(projectRoot)
      await updateJsonAtomic<UsageLedgerEntry[]>(
        ledgerPath,
        [],
        (entries) => [...entries, entry],
        ProjectLedgerArraySchema
      )
    }

    const globalPath = await this.getGlobalPath()
    const globalData = await updateJsonAtomic<GlobalUsageData>(
      globalPath,
      createEmptyGlobalData(),
      (current) => {
        const nextGlobal = accumulateTotals(current.global, entry.metrics, entry.costUsd)
        const nextByModelGlobal: Record<string, UsageTotals> = {
          ...current.byModelGlobal,
          [entry.modelId]: accumulateTotals(
            current.byModelGlobal[entry.modelId] ?? emptyUsageTotals(),
            entry.metrics,
            entry.costUsd
          )
        }

        const nextProjects = { ...current.projects }
        if (entry.projectId) {
          const prevBucket = nextProjects[entry.projectId] ?? {
            projectName: entry.projectName ?? null,
            totals: emptyUsageTotals(),
            byModel: {}
          }
          nextProjects[entry.projectId] = {
            projectName: entry.projectName ?? prevBucket.projectName ?? null,
            totals: accumulateTotals(prevBucket.totals, entry.metrics, entry.costUsd),
            byModel: {
              ...prevBucket.byModel,
              [entry.modelId]: accumulateTotals(
                prevBucket.byModel[entry.modelId] ?? emptyUsageTotals(),
                entry.metrics,
                entry.costUsd
              )
            }
          }
        }

        const nextEntries = [entry, ...current.entries].slice(0, MAX_GLOBAL_ENTRIES)
        const entryDate = new Date(entry.timestamp)
        const entryMonthKey = Number.isNaN(entryDate.getTime())
          ? getLocalMonthKey(nowDate)
          : getLocalMonthKey(entryDate)
        const nextMonthlyTotalsUsd: Record<string, number> = {
          ...(current.monthlyTotalsUsd ?? {})
        }
        const prevMonthTotal =
          typeof nextMonthlyTotalsUsd[entryMonthKey] === 'number'
            ? nextMonthlyTotalsUsd[entryMonthKey]
            : computeTrackedCostForMonth(current.entries, entryMonthKey)
        nextMonthlyTotalsUsd[entryMonthKey] = roundUsd(prevMonthTotal + Math.max(0, entry.costUsd))

        return {
          version: 1,
          updatedAt: nowIso,
          global: nextGlobal,
          byModelGlobal: nextByModelGlobal,
          projects: nextProjects,
          entries: nextEntries,
          monthlyLimitUsd: current.monthlyLimitUsd ?? null,
          monthlyOffset: current.monthlyOffset ?? null,
          monthlyTotalsUsd: nextMonthlyTotalsUsd
        }
      },
      GlobalUsageDataSchema
    )
    this.cachedGlobalData = { path: globalPath, data: globalData }

    const summary = await this.buildSummaryFromGlobal(globalData, entry.projectId, projectRoot)
    this.emit(summary)
    return { entry, summary }
  }

  private async buildSummaryFromGlobal(
    globalData: GlobalUsageData,
    activeProjectId: string | null,
    projectRootOverride?: string | null
  ): Promise<UsageSummary> {
    let project: UsageTotals | null = null
    let byModelProject: ModelUsageBreakdown[] = []

    if (activeProjectId) {
      const projectRoot =
        projectRootOverride ??
        (this.resolveProjectRoot ? this.resolveProjectRoot(activeProjectId) : null)

      if (projectRoot) {
        const entries = await readJsonFile<UsageLedgerEntry[]>(
          this.getProjectLedgerPath(projectRoot),
          [],
          ProjectLedgerArraySchema
        )
        const agg = aggregateProjectEntries(entries)
        project = agg.totals
        byModelProject = mapByModelToBreakdown(agg.byModel)
      } else if (globalData.projects[activeProjectId]) {
        const bucket = globalData.projects[activeProjectId]
        project = bucket.totals
        byModelProject = mapByModelToBreakdown(bucket.byModel)
      } else {
        project = emptyUsageTotals()
      }
    }

    return {
      global: globalData.global,
      project,
      activeProjectId,
      byModelGlobal: mapByModelToBreakdown(globalData.byModelGlobal),
      byModelProject,
      monthly: buildMonthlyBudget(globalData, this.now()),
      updatedAt: globalData.updatedAt
    }
  }

  async updateBudget(
    input: UpdateUsageBudgetRequest,
    activeProjectId: string | null = null,
    projectRootOverride?: string | null
  ): Promise<UsageSummary> {
    const globalPath = await this.getGlobalPath()
    const nowDate = this.now()
    const nowIso = nowDate.toISOString()
    const monthKey = getLocalMonthKey(nowDate)

    const globalData = await updateJsonAtomic<GlobalUsageData>(
      globalPath,
      createEmptyGlobalData(),
      (current) => {
        let nextMonthlyLimitUsd = current.monthlyLimitUsd ?? null
        if (input.monthlyLimitUsd !== undefined) {
          nextMonthlyLimitUsd =
            input.monthlyLimitUsd === null ? null : roundUsd(input.monthlyLimitUsd)
        }

        let nextMonthlyOffset =
          current.monthlyOffset && current.monthlyOffset.monthKey === monthKey
            ? current.monthlyOffset
            : null

        if (input.currentMonthlyCostUsd !== undefined) {
          const trackedCostUsd =
            current.monthlyTotalsUsd && typeof current.monthlyTotalsUsd[monthKey] === 'number'
              ? roundUsd(current.monthlyTotalsUsd[monthKey])
              : computeTrackedCostForMonth(current.entries, monthKey)
          const offsetUsd = roundUsd(input.currentMonthlyCostUsd - trackedCostUsd)
          nextMonthlyOffset = { monthKey, offsetUsd }
        }

        return {
          ...current,
          updatedAt: nowIso,
          monthlyLimitUsd: nextMonthlyLimitUsd,
          monthlyOffset: nextMonthlyOffset
        }
      },
      GlobalUsageDataSchema
    )
    this.cachedGlobalData = { path: globalPath, data: globalData }

    const summary = await this.buildSummaryFromGlobal(
      globalData,
      activeProjectId,
      projectRootOverride
    )
    this.emit(summary)
    return summary
  }

  async getSummary(
    activeProjectId: string | null = null,
    projectRootOverride?: string | null
  ): Promise<UsageSummary> {
    const globalData = await this.loadGlobalData()
    return this.buildSummaryFromGlobal(globalData, activeProjectId, projectRootOverride)
  }

  /**
   * Local app-side guard that blocks outbound API calls when monthly spend
   * reaches or exceeds the configured local limit.
   */
  async assertWithinMonthlyBudget(): Promise<void> {
    const globalData = await this.loadGlobalData()
    const { limitExceeded, effectiveCostUsd, limitUsd, percentUsed } = buildMonthlyBudget(
      globalData,
      this.now()
    )
    if (limitExceeded && limitUsd !== null) {
      throw new BudgetLimitExceededError(effectiveCostUsd, limitUsd, percentUsed ?? 100)
    }
  }

  async listLedger(
    options: {
      scope?: 'project' | 'global'
      projectId?: string | null
      projectRoot?: string | null
      limit?: number
    } = {}
  ): Promise<UsageLedgerEntry[]> {
    const scope = options.scope ?? (options.projectId ? 'project' : 'global')
    const limit = options.limit ?? 200

    if (scope === 'project' && options.projectId) {
      const projectRoot =
        options.projectRoot ??
        (this.resolveProjectRoot ? this.resolveProjectRoot(options.projectId) : null)

      if (projectRoot) {
        const entries = await readJsonFile<UsageLedgerEntry[]>(
          this.getProjectLedgerPath(projectRoot),
          [],
          ProjectLedgerArraySchema
        )
        return [...entries].reverse().slice(0, limit)
      }

      const globalData = await this.loadGlobalData()
      return globalData.entries
        .filter((item) => item.projectId === options.projectId)
        .slice(0, limit)
    }

    const globalData = await this.loadGlobalData()
    return globalData.entries.slice(0, limit)
  }

  async getProjectTotalCost(
    projectId: string,
    projectRootOverride?: string | null
  ): Promise<number> {
    const summary = await this.getSummary(projectId, projectRootOverride)
    return summary.project?.costUsd ?? 0
  }
}
