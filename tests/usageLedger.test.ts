import { mkdtemp, readFile, rm } from 'fs/promises'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  BudgetLimitExceededError,
  UsageLedger,
  getLocalMonthKey
} from '../src/main/storage/usageLedger'
import { UpdateUsageBudgetRequestSchema } from '../src/shared/ipcSchemas'
import type { UsageSummary } from '../src/shared/types'

describe('UsageLedger', () => {
  let userDataDir: string
  let projectADir: string
  let projectBDir: string

  beforeEach(async () => {
    userDataDir = await mkdtemp(path.join(os.tmpdir(), 'muse-ledger-global-'))
    projectADir = await mkdtemp(path.join(os.tmpdir(), 'muse-ledger-projA-'))
    projectBDir = await mkdtemp(path.join(os.tmpdir(), 'muse-ledger-projB-'))
  })

  afterEach(async () => {
    await rm(userDataDir, { recursive: true, force: true })
    await rm(projectADir, { recursive: true, force: true })
    await rm(projectBDir, { recursive: true, force: true })
  })

  it('maintains atomic consistency across concurrent writes', async () => {
    const ledger = new UsageLedger({
      userDataPath: userDataDir,
      resolveProjectRoot: (id) => (id === 'proj-a' ? projectADir : null)
    })

    const count = 25
    await Promise.all(
      Array.from({ length: count }, (_, i) =>
        ledger.recordUsage({
          runId: `run-${i}`,
          projectId: 'proj-a',
          projectName: 'Project A',
          modelId: 'muse-image-2.0',
          studioMode: 'image',
          endpoint: '/v1/images/generations',
          status: 'completed',
          metrics: { imagesGenerated: 1 },
          costUsd: 0.01,
          inputAssetIds: [],
          outputAssetIds: []
        })
      )
    )

    const summary = await ledger.getSummary('proj-a')
    expect(summary.global.runCount).toBe(count)
    expect(summary.global.imagesGenerated).toBe(count)
    expect(summary.global.costUsd).toBeCloseTo(0.25, 6)

    expect(summary.project?.runCount).toBe(count)
    expect(summary.project?.imagesGenerated).toBe(count)
    expect(summary.project?.costUsd).toBeCloseTo(0.25, 6)

    // Verify per-project ledger file on disk contains every single entry
    const projectLedgerRaw = await readFile(
      path.join(projectADir, '.muse', 'ledger.json'),
      'utf8'
    )
    const projectEntries = JSON.parse(projectLedgerRaw) as Array<{ runId: string }>
    expect(projectEntries).toHaveLength(count)
    expect(new Set(projectEntries.map((e) => e.runId)).size).toBe(count)

    // Verify global ledger file on disk matches
    const globalRaw = await readFile(path.join(userDataDir, 'usage-global.json'), 'utf8')
    const globalData = JSON.parse(globalRaw) as {
      global: { runCount: number; costUsd: number }
      entries: unknown[]
    }
    expect(globalData.global.runCount).toBe(count)
    expect(globalData.global.costUsd).toBeCloseTo(0.25, 6)
    expect(globalData.entries).toHaveLength(count)
  })

  it('rolls up multiple projects into global totals while keeping project ledgers isolated', async () => {
    const roots: Record<string, string> = {
      'proj-a': projectADir,
      'proj-b': projectBDir
    }
    const ledger = new UsageLedger({
      userDataPath: userDataDir,
      resolveProjectRoot: (id) => roots[id] ?? null
    })

    await ledger.recordUsage({
      runId: 'r-a1',
      projectId: 'proj-a',
      projectName: 'Alpha',
      modelId: 'muse-spark-1.3',
      studioMode: 'reasoning',
      endpoint: '/v1/responses',
      status: 'completed',
      metrics: { inputTokens: 100_000, outputTokens: 20_000 },
      costUsd: 0.21,
      inputAssetIds: [],
      outputAssetIds: []
    })

    await ledger.recordUsage({
      runId: 'r-b1',
      projectId: 'proj-b',
      projectName: 'Beta',
      modelId: 'muse-video-2.0',
      studioMode: 'video',
      endpoint: '/v1/videos',
      status: 'completed',
      metrics: { videoSeconds: 5 },
      costUsd: 0.4,
      inputAssetIds: [],
      outputAssetIds: []
    })

    const summaryA = await ledger.getSummary('proj-a')
    expect(summaryA.project?.runCount).toBe(1)
    expect(summaryA.project?.costUsd).toBeCloseTo(0.21, 6)
    expect(summaryA.global.runCount).toBe(2)
    expect(summaryA.global.costUsd).toBeCloseTo(0.61, 6)
    expect(summaryA.byModelGlobal).toHaveLength(2)
    expect(summaryA.byModelProject).toHaveLength(1)
    expect(summaryA.byModelProject[0].modelId).toBe('muse-spark-1.3')

    const summaryB = await ledger.getSummary('proj-b')
    expect(summaryB.project?.runCount).toBe(1)
    expect(summaryB.project?.costUsd).toBeCloseTo(0.4, 6)
    expect(summaryB.byModelProject[0].modelId).toBe('muse-video-2.0')

    const listA = await ledger.listLedger({ scope: 'project', projectId: 'proj-a' })
    expect(listA).toHaveLength(1)
    expect(listA[0].runId).toBe('r-a1')

    const listGlobal = await ledger.listLedger({ scope: 'global' })
    expect(listGlobal).toHaveLength(2)
    expect(listGlobal[0].runId).toBe('r-b1') // newest first
    expect(listGlobal[1].runId).toBe('r-a1')
  })

  it('emits onUpdated notifications and supports unsubscribing', async () => {
    const ledger = new UsageLedger({
      userDataPath: userDataDir,
      resolveProjectRoot: (id) => (id === 'proj-a' ? projectADir : null)
    })

    const received: UsageSummary[] = []
    const unsubscribe = ledger.onUpdated((summary) => {
      received.push(summary)
    })

    await ledger.recordUsage({
      runId: 'e1',
      projectId: 'proj-a',
      projectName: 'Alpha',
      modelId: 'muse-image-2.0',
      studioMode: 'image',
      endpoint: '/v1/images/generations',
      status: 'completed',
      metrics: { imagesGenerated: 2 },
      costUsd: 0.02,
      inputAssetIds: [],
      outputAssetIds: []
    })

    expect(received).toHaveLength(1)
    expect(received[0].global.runCount).toBe(1)
    expect(received[0].global.costUsd).toBeCloseTo(0.02, 6)

    unsubscribe()

    await ledger.recordUsage({
      runId: 'e2',
      projectId: 'proj-a',
      projectName: 'Alpha',
      modelId: 'muse-image-2.0',
      studioMode: 'image',
      endpoint: '/v1/images/generations',
      status: 'completed',
      metrics: { imagesGenerated: 1 },
      costUsd: 0.01,
      inputAssetIds: [],
      outputAssetIds: []
    })

    expect(received).toHaveLength(1)
    expect(await ledger.getProjectTotalCost('proj-a')).toBeCloseTo(0.03, 6)
  })

  it('tracks current-month cost offset and adds future runs on top', async () => {
    const currentDate = new Date(2026, 11, 15, 12, 0, 0) // Dec 2026 local
    const prevMonthDate = new Date(2026, 10, 20, 12, 0, 0) // Nov 2026 local
    const ledger = new UsageLedger({
      userDataPath: userDataDir,
      resolveProjectRoot: (id) => (id === 'proj-a' ? projectADir : null),
      now: () => currentDate
    })

    // Prior month entry should count in global totals, not current month trackedCostUsd
    await ledger.recordUsage({
      runId: 'prev-1',
      projectId: 'proj-a',
      modelId: 'muse-spark-1.3',
      studioMode: 'reasoning',
      endpoint: '/v1/responses',
      status: 'completed',
      timestamp: prevMonthDate.toISOString(),
      metrics: { inputTokens: 1000 },
      costUsd: 5.0,
      inputAssetIds: [],
      outputAssetIds: []
    })

    await ledger.recordUsage({
      runId: 'curr-1',
      projectId: 'proj-a',
      modelId: 'muse-image-2.0',
      studioMode: 'image',
      endpoint: '/v1/images/generations',
      status: 'completed',
      timestamp: currentDate.toISOString(),
      metrics: { imagesGenerated: 2 },
      costUsd: 1.5,
      inputAssetIds: [],
      outputAssetIds: []
    })

    const initial = await ledger.getSummary('proj-a')
    expect(initial.global.costUsd).toBeCloseTo(6.5, 6)
    expect(initial.monthly).toEqual({
      monthKey: getLocalMonthKey(currentDate),
      trackedCostUsd: 1.5,
      costOffsetUsd: 0,
      effectiveCostUsd: 1.5,
      limitUsd: null,
      percentUsed: null,
      limitExceeded: false
    })

    const emitted: UsageSummary[] = []
    ledger.onUpdated((s) => emitted.push(s))

    const updated = await ledger.updateBudget({ currentMonthlyCostUsd: 10 }, 'proj-a')
    expect(updated.monthly).toEqual({
      monthKey: '2026-12',
      trackedCostUsd: 1.5,
      costOffsetUsd: 8.5,
      effectiveCostUsd: 10,
      limitUsd: null,
      percentUsed: null,
      limitExceeded: false
    })
    expect(emitted).toHaveLength(1)
    expect(emitted[0].monthly.effectiveCostUsd).toBe(10)

    // Future run in the same month adds on top of effective cost
    const { summary: afterRun } = await ledger.recordUsage({
      runId: 'curr-2',
      projectId: 'proj-a',
      modelId: 'muse-image-2.0',
      studioMode: 'image',
      endpoint: '/v1/images/generations',
      status: 'completed',
      timestamp: currentDate.toISOString(),
      metrics: { imagesGenerated: 1 },
      costUsd: 2.25,
      inputAssetIds: [],
      outputAssetIds: []
    })
    expect(afterRun.monthly.trackedCostUsd).toBeCloseTo(3.75, 6)
    expect(afterRun.monthly.costOffsetUsd).toBeCloseTo(8.5, 6)
    expect(afterRun.monthly.effectiveCostUsd).toBeCloseTo(12.25, 6)
  })

  it('computes exact percentUsed and clears limit when set to null', async () => {
    const currentDate = new Date(2026, 11, 15, 12, 0, 0)
    const ledger = new UsageLedger({
      userDataPath: userDataDir,
      now: () => currentDate
    })

    await ledger.updateBudget({ currentMonthlyCostUsd: 28.5, monthlyLimitUsd: 100 })
    const summary1 = await ledger.getSummary()
    expect(summary1.monthly.limitUsd).toBe(100)
    expect(summary1.monthly.percentUsed).toBe(28.5)

    // Over budget (> 100%)
    await ledger.updateBudget({ monthlyLimitUsd: 20 })
    const summary2 = await ledger.getSummary()
    expect(summary2.monthly.limitUsd).toBe(20)
    expect(summary2.monthly.percentUsed).toBe(142.5)

    // Clearing limit sets percentUsed to null
    await ledger.updateBudget({ monthlyLimitUsd: null })
    const summary3 = await ledger.getSummary()
    expect(summary3.monthly.limitUsd).toBeNull()
    expect(summary3.monthly.percentUsed).toBeNull()
    expect(summary3.monthly.effectiveCostUsd).toBe(28.5)
  })

  it('resets stale month offset on month rollover while preserving monthlyLimitUsd', async () => {
    let clock = new Date(2026, 11, 31, 23, 55, 0) // Dec 2026
    const ledger = new UsageLedger({
      userDataPath: userDataDir,
      now: () => clock
    })

    await ledger.updateBudget({ currentMonthlyCostUsd: 40, monthlyLimitUsd: 100 })
    const decSummary = await ledger.getSummary()
    expect(decSummary.monthly).toEqual({
      monthKey: '2026-12',
      trackedCostUsd: 0,
      costOffsetUsd: 40,
      effectiveCostUsd: 40,
      limitUsd: 100,
      percentUsed: 40,
      limitExceeded: false
    })

    // Roll over to Jan 2027
    clock = new Date(2027, 0, 1, 0, 5, 0)
    const janSummary = await ledger.getSummary()
    expect(janSummary.monthly).toEqual({
      monthKey: '2027-01',
      trackedCostUsd: 0,
      costOffsetUsd: 0,
      effectiveCostUsd: 0,
      limitUsd: 100,
      percentUsed: 0,
      limitExceeded: false
    })
  })

  it('validates UpdateUsageBudgetRequestSchema constraints', () => {
    expect(UpdateUsageBudgetRequestSchema.safeParse({ currentMonthlyCostUsd: 0 }).success).toBe(
      true
    )
    expect(UpdateUsageBudgetRequestSchema.safeParse({ monthlyLimitUsd: null }).success).toBe(true)
    expect(UpdateUsageBudgetRequestSchema.safeParse({ monthlyLimitUsd: 50 }).success).toBe(true)
    expect(UpdateUsageBudgetRequestSchema.safeParse({ monthlyLimitUsd: 0 }).success).toBe(false)
    expect(UpdateUsageBudgetRequestSchema.safeParse({ monthlyLimitUsd: -10 }).success).toBe(false)
    expect(UpdateUsageBudgetRequestSchema.safeParse({ currentMonthlyCostUsd: -1 }).success).toBe(
      false
    )
    expect(
      UpdateUsageBudgetRequestSchema.safeParse({ currentMonthlyCostUsd: Number.POSITIVE_INFINITY })
        .success
    ).toBe(false)
  })

  it('computes limitExceeded accurately and blocks via assertWithinMonthlyBudget', async () => {
    const currentDate = new Date(2026, 11, 15, 12, 0, 0)
    const ledger = new UsageLedger({
      userDataPath: userDataDir,
      now: () => currentDate
    })

    // No limit set -> never exceeded
    await ledger.updateBudget({ currentMonthlyCostUsd: 50, monthlyLimitUsd: null })
    expect((await ledger.getSummary()).monthly.limitExceeded).toBe(false)
    await expect(ledger.assertWithinMonthlyBudget()).resolves.toBeUndefined()

    // Strictly below limit -> allowed
    await ledger.updateBudget({ monthlyLimitUsd: 50.01 })
    expect((await ledger.getSummary()).monthly.limitExceeded).toBe(false)
    await expect(ledger.assertWithinMonthlyBudget()).resolves.toBeUndefined()

    // Exactly at limit -> exceeded & blocked
    await ledger.updateBudget({ monthlyLimitUsd: 50 })
    expect((await ledger.getSummary()).monthly.limitExceeded).toBe(true)
    await expect(ledger.assertWithinMonthlyBudget()).rejects.toThrow(BudgetLimitExceededError)
    try {
      await ledger.assertWithinMonthlyBudget()
    } catch (err) {
      expect(err).toBeInstanceOf(BudgetLimitExceededError)
      const budgetErr = err as BudgetLimitExceededError
      expect(budgetErr.code).toBe('BUDGET_LIMIT_EXCEEDED')
      expect(budgetErr.effectiveCostUsd).toBe(50)
      expect(budgetErr.limitUsd).toBe(50)
      expect(budgetErr.percentUsed).toBe(100)
      expect(budgetErr.message).toMatch(/local app-side guard/i)
      expect(budgetErr.message).toMatch(/dev\.meta\.ai/i)
    }

    // Over limit -> exceeded & blocked
    await ledger.updateBudget({ monthlyLimitUsd: 40 })
    expect((await ledger.getSummary()).monthly.limitExceeded).toBe(true)
    await expect(ledger.assertWithinMonthlyBudget()).rejects.toThrow(BudgetLimitExceededError)

    // Raising limit above effective cost -> allowed again
    await ledger.updateBudget({ monthlyLimitUsd: 75 })
    expect((await ledger.getSummary()).monthly.limitExceeded).toBe(false)
    await expect(ledger.assertWithinMonthlyBudget()).resolves.toBeUndefined()

    // Lowering to exceeded, then clearing limit -> allowed again
    await ledger.updateBudget({ monthlyLimitUsd: 25 })
    expect((await ledger.getSummary()).monthly.limitExceeded).toBe(true)
    await ledger.updateBudget({ monthlyLimitUsd: null })
    expect((await ledger.getSummary()).monthly.limitExceeded).toBe(false)
    await expect(ledger.assertWithinMonthlyBudget()).resolves.toBeUndefined()
  })
})
