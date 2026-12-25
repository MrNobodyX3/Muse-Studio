import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  ExternalLink,
  FolderOpen,
  Globe,
  RefreshCw,
  ShieldAlert,
  X
} from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'
import type { ModelUsageBreakdown, UsageTotals } from '@shared/types'

function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0.00'
  if (amount < 0.01) return `$${amount.toFixed(4)}`
  if (amount < 1) return `$${amount.toFixed(3)}`
  return `$${amount.toFixed(2)}`
}

function formatSignedUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return '$0.00'
  const sign = amount > 0 ? '+' : '-'
  const abs = Math.abs(amount)
  if (abs < 0.01) return `${sign}$${abs.toFixed(4)}`
  if (abs < 1) return `${sign}$${abs.toFixed(3)}`
  return `${sign}$${abs.toFixed(2)}`
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0%'
  return Number.isInteger(value) ? `${value}%` : `${value.toFixed(1)}%`
}

function formatInputValue(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return ''
  return value.toFixed(2)
}

function formatNum(n: number): string {
  if (!Number.isFinite(n)) return '0'
  return Math.round(n).toLocaleString()
}

function getBudgetColor(percentUsed: number): {
  bar: string
  text: string
  bg: string
  border: string
} {
  if (percentUsed >= 100) {
    return {
      bar: 'var(--status-error)',
      text: 'var(--status-error)',
      bg: 'var(--status-error-soft)',
      border: 'var(--status-error)'
    }
  }
  if (percentUsed >= 80) {
    return {
      bar: 'var(--status-warning)',
      text: 'var(--status-warning)',
      bg: 'var(--status-warning-soft)',
      border: 'var(--status-warning)'
    }
  }
  return {
    bar: 'var(--accent-primary)',
    text: 'var(--accent-sky)',
    bg: 'var(--accent-soft)',
    border: 'var(--accent-border)'
  }
}

function TotalsCard({
  label,
  icon,
  totals,
  highlighted
}: {
  label: string
  icon: React.ReactNode
  totals: UsageTotals | null
  highlighted?: boolean
}) {
  const tokens = totals
    ? totals.inputTokens + totals.outputTokens + totals.reasoningTokens
    : 0
  return (
    <div
      className="rounded-xl border p-3.5"
      style={{
        backgroundColor: highlighted ? 'var(--accent-soft)' : 'var(--bg-elevated)',
        borderColor: highlighted ? 'var(--accent-border)' : 'var(--border-subtle)'
      }}
    >
      <div className="flex items-center justify-between mb-2">
        <span
          className="flex items-center gap-1.5 text-xs font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          {icon}
          {label}
        </span>
        <span
          className="text-[11px] tabular-nums"
          style={{ color: 'var(--text-muted)' }}
        >
          {totals ? `${totals.runCount} runs` : 'No project'}
        </span>
      </div>
      <div
        className="text-2xl font-semibold tabular-nums tracking-tight"
        style={{ color: 'var(--text-primary)' }}
      >
        {totals ? formatUsd(totals.costUsd) : '—'}
      </div>
      {totals && (
        <div
          className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>{formatNum(tokens)} tok</span>
          {totals.imagesGenerated > 0 && <span>{totals.imagesGenerated} img</span>}
          {totals.videoSeconds > 0 && <span>{totals.videoSeconds.toFixed(1)}s vid</span>}
          {totals.audioMinutes > 0 && <span>{totals.audioMinutes.toFixed(2)}m audio</span>}
          {totals.samImages > 0 && <span>{totals.samImages} seg</span>}
        </div>
      )}
    </div>
  )
}

function BreakdownRow({ row }: { row: ModelUsageBreakdown }) {
  const tokens = row.inputTokens + row.outputTokens + row.reasoningTokens
  return (
    <div
      className="flex items-center justify-between gap-3 py-2.5 border-b last:border-b-0"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="min-w-0">
        <div
          className="text-xs font-medium truncate"
          style={{ color: 'var(--text-primary)' }}
        >
          {row.modelName}
        </div>
        <div
          className="text-[11px] font-mono truncate"
          style={{ color: 'var(--text-muted)' }}
        >
          {row.modelId}
        </div>
      </div>
      <div className="text-right shrink-0 tabular-nums">
        <div
          className="text-xs font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          {formatUsd(row.costUsd)}
        </div>
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {row.runCount} runs
          {tokens > 0 ? ` · ${formatNum(tokens)} tok` : ''}
          {row.imagesGenerated > 0 ? ` · ${row.imagesGenerated} img` : ''}
          {row.videoSeconds > 0 ? ` · ${row.videoSeconds.toFixed(0)}s` : ''}
        </div>
      </div>
    </div>
  )
}

function MonthlyBudgetSection() {
  const monthly = useAppStore((s) => s.usageSummary.monthly)
  const updateUsageBudget = useAppStore((s) => s.updateUsageBudget)
  const open = useAppStore((s) => s.usageDrawerOpen)

  const [currentCostInput, setCurrentCostInput] = useState<string>(() =>
    formatInputValue(monthly.effectiveCostUsd)
  )
  const [limitInput, setLimitInput] = useState<string>(() =>
    formatInputValue(monthly.limitUsd)
  )
  const [validationError, setValidationError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const prevOpenRef = useRef(false)
  const prevMonthKeyRef = useRef(monthly.monthKey)

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current
    const monthChanged = monthly.monthKey !== prevMonthKeyRef.current
    prevOpenRef.current = open
    prevMonthKeyRef.current = monthly.monthKey
    if (justOpened || monthChanged) {
      setCurrentCostInput(formatInputValue(monthly.effectiveCostUsd))
      setLimitInput(formatInputValue(monthly.limitUsd))
      setValidationError(null)
    }
  }, [open, monthly.monthKey, monthly.effectiveCostUsd, monthly.limitUsd])

  const hasLimit =
    monthly.limitUsd !== null &&
    Number.isFinite(monthly.limitUsd) &&
    monthly.limitUsd > 0 &&
    monthly.percentUsed !== null &&
    Number.isFinite(monthly.percentUsed)

  const percentUsed = hasLimit ? Math.max(0, monthly.percentUsed!) : null
  const isBlocked = Boolean(monthly.limitExceeded)
  const clampedBarPercent = percentUsed !== null ? Math.min(100, percentUsed) : 0
  const budgetColors = isBlocked
    ? getBudgetColor(100)
    : percentUsed !== null
      ? getBudgetColor(percentUsed)
      : null

  const deltaFromLimit =
    hasLimit ? monthly.limitUsd! - monthly.effectiveCostUsd : null

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setValidationError(null)

    const trimmedCost = currentCostInput.trim()
    const trimmedLimit = limitInput.trim()

    const payload: {
      currentMonthlyCostUsd?: number
      monthlyLimitUsd?: number | null
    } = {}

    if (trimmedCost !== '') {
      const parsedCost = Number(trimmedCost)
      if (!Number.isFinite(parsedCost) || parsedCost < 0) {
        setValidationError('Current cost must be a valid number of $0.00 or more.')
        return
      }
      payload.currentMonthlyCostUsd = parsedCost
    }

    if (trimmedLimit === '') {
      if (monthly.limitUsd !== null) {
        payload.monthlyLimitUsd = null
      }
    } else {
      const parsedLimit = Number(trimmedLimit)
      if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
        setValidationError('Monthly limit must be greater than $0.00 (or leave blank to clear).')
        return
      }
      payload.monthlyLimitUsd = parsedLimit
    }

    if (
      payload.currentMonthlyCostUsd === undefined &&
      payload.monthlyLimitUsd === undefined
    ) {
      return
    }

    setIsSaving(true)
    try {
      const res = await updateUsageBudget(payload)
      if (!res.ok && res.message) {
        setValidationError(res.message)
      }
    } finally {
      setIsSaving(false)
    }
  }

  const handleClearLimit = async () => {
    setValidationError(null)
    setIsSaving(true)
    try {
      const res = await updateUsageBudget({ monthlyLimitUsd: null })
      if (!res.ok && res.message) {
        setValidationError(res.message)
      }
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section
      className="rounded-xl border p-4 space-y-3.5"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: budgetColors ? budgetColors.border : 'var(--border-subtle)'
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              Monthly Budget &amp; Cost
            </h3>
            <span
              className="px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border-subtle)'
              }}
            >
              {monthly.monthKey}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
            <span
              className="text-2xl font-semibold tabular-nums tracking-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              {formatUsd(monthly.effectiveCostUsd)}
            </span>
            {hasLimit && (
              <span
                className="text-xs tabular-nums"
                style={{ color: 'var(--text-secondary)' }}
              >
                of {formatUsd(monthly.limitUsd!)}/mo
              </span>
            )}
          </div>
        </div>

        {hasLimit && percentUsed !== null && budgetColors && (
          <div
            className="px-2.5 py-1 rounded-lg text-sm font-semibold tabular-nums shrink-0"
            style={{
              backgroundColor: budgetColors.bg,
              color: budgetColors.text
            }}
          >
            {formatPercent(percentUsed)}
          </div>
        )}
      </div>

      {/* Blocked banner when limit is reached/exceeded */}
      {isBlocked && (
        <div
          className="flex items-start gap-2.5 rounded-lg border p-3 text-xs"
          style={{
            backgroundColor: 'var(--status-error-soft)',
            borderColor: 'var(--status-error)',
            color: 'var(--text-primary)'
          }}
        >
          <ShieldAlert
            className="w-4 h-4 shrink-0 mt-0.5"
            style={{ color: 'var(--status-error)' }}
          />
          <div className="space-y-0.5 leading-relaxed">
            <div className="font-semibold" style={{ color: 'var(--status-error)' }}>
              API Calls Blocked Locally
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              All outbound Meta API calls (including realtime voice/ASR sessions) are
              blocked inside Muse Studio until you raise or clear this limit, or the next
              calendar month begins.
            </p>
          </div>
        </div>
      )}

      {/* Progress bar when limit is active */}
      {hasLimit && percentUsed !== null && budgetColors && (
        <div className="space-y-1.5">
          <div
            className="h-2 w-full rounded-full overflow-hidden"
            style={{ backgroundColor: 'var(--bg-canvas)' }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${clampedBarPercent}%`,
                backgroundColor: budgetColors.bar
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span style={{ color: budgetColors.text }}>
              {deltaFromLimit !== null && deltaFromLimit >= 0
                ? `${formatUsd(deltaFromLimit)} remaining this month`
                : `${formatUsd(Math.abs(deltaFromLimit ?? 0))} over monthly limit`}
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              {formatPercent(percentUsed)} used
            </span>
          </div>
        </div>
      )}

      {/* Breakdown line */}
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] tabular-nums"
        style={{ color: 'var(--text-secondary)' }}
      >
        <span>App-tracked this month: {formatUsd(monthly.trackedCostUsd)}</span>
        {monthly.costOffsetUsd !== 0 && (
          <>
            <span style={{ color: 'var(--border-strong)' }}>·</span>
            <span>Manual adjustment: {formatSignedUsd(monthly.costOffsetUsd)}</span>
          </>
        )}
      </div>

      {/* Editable inputs */}
      <form onSubmit={(e) => void handleSave(e)} className="space-y-2.5 pt-1">
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span
              className="text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Current Cost ($)
            </span>
            <div className="relative">
              <span
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs tabular-nums"
                style={{ color: 'var(--text-muted)' }}
              >
                $
              </span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={currentCostInput}
                onChange={(e) => {
                  setCurrentCostInput(e.target.value)
                  if (validationError) setValidationError(null)
                }}
                disabled={isSaving}
                className="w-full h-9 pl-6 pr-2.5 rounded-lg border text-xs tabular-nums outline-none transition-colors disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
                }}
              />
            </div>
          </label>

          <label className="block space-y-1">
            <span
              className="text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Monthly Limit ($)
            </span>
            <div className="relative">
              <span
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs tabular-nums"
                style={{ color: 'var(--text-muted)' }}
              >
                $
              </span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                placeholder="No limit"
                value={limitInput}
                onChange={(e) => {
                  setLimitInput(e.target.value)
                  if (validationError) setValidationError(null)
                }}
                disabled={isSaving}
                className="w-full h-9 pl-6 pr-2.5 rounded-lg border text-xs tabular-nums outline-none transition-colors disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
                }}
              />
            </div>
          </label>
        </div>

        {validationError && (
          <p
            className="text-[11px] leading-snug"
            style={{ color: 'var(--status-error)' }}
          >
            {validationError}
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          {monthly.limitUsd !== null && (
            <button
              type="button"
              onClick={() => void handleClearLimit()}
              disabled={isSaving}
              className="h-8 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                backgroundColor: 'transparent',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              Clear Limit
            </button>
          )}
          <button
            type="submit"
            disabled={isSaving}
            className="h-8 px-3.5 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: '#FFFFFF'
            }}
          >
            {isSaving ? 'Saving...' : 'Save Budget'}
          </button>
        </div>
      </form>

      {/* Local Guard Disclaimer + dev.meta.ai Setup Guide */}
      <div
        className="rounded-lg border p-3 space-y-2.5"
        style={{
          backgroundColor: 'var(--status-warning-soft)',
          borderColor: 'var(--status-warning)'
        }}
      >
        <div className="flex items-start gap-2">
          <ShieldAlert
            className="w-4 h-4 shrink-0 mt-0.5"
            style={{ color: 'var(--status-warning)' }}
          />
          <div className="text-[11px] leading-relaxed space-y-1">
            <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              Local App Guard Only — Not an API Restriction
            </div>
            <p style={{ color: 'var(--text-secondary)' }}>
              This limiter blocks outbound calls inside Muse Studio based on local usage
              tracking plus your entered cost. It does{' '}
              <strong style={{ color: 'var(--text-primary)' }}>not</strong> restrict your
              API key on Meta&apos;s servers—calls from other apps/scripts or slight
              overage from an in-flight request are not prevented by Meta.
            </p>
          </div>
        </div>

        <div
          className="pt-2 border-t flex items-center justify-between gap-2 flex-wrap"
          style={{ borderColor: 'rgba(245, 158, 11, 0.25)' }}
        >
          <button
            type="button"
            onClick={() => setGuideOpen((v) => !v)}
            className="flex items-center gap-1 text-[11px] font-medium cursor-pointer hover:underline"
            style={{ color: 'var(--text-primary)' }}
          >
            {guideOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
            How to set up limits on dev.meta.ai
          </button>
          <a
            href="https://dev.meta.ai"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--accent-sky)'
            }}
          >
            Open dev.meta.ai
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        {guideOpen && (
          <ol
            className="list-decimal list-inside space-y-1.5 text-[11px] leading-relaxed pt-1"
            style={{ color: 'var(--text-secondary)' }}
          >
            <li>
              Sign in to the Meta developer portal at{' '}
              <strong style={{ color: 'var(--text-primary)' }}>dev.meta.ai</strong>.
            </li>
            <li>
              Go to <strong style={{ color: 'var(--text-primary)' }}>Billing</strong> to
              review your payment threshold and configure{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Spend Limit Alerts</strong>.
              Meta Model API is pay-as-you-go with no hard spending cap by default—alerts
              email you when spend crosses your threshold, and you remain responsible for
              incurred charges.
            </li>
            <li>
              Open the <strong style={{ color: 'var(--text-primary)' }}>Usage</strong>{' '}
              dashboard to check real-time token, image, video, and audio spend against
              your Muse Studio total.
            </li>
            <li>
              In API key management, consider creating a{' '}
              <strong style={{ color: 'var(--text-primary)' }}>dedicated key</strong> for
              Muse Studio so you can revoke or rotate it independently (note: rate limits
              like RPM/TPM apply per team/account workspace).
            </li>
          </ol>
        )}
      </div>
    </section>
  )
}

export function UsageDrawer() {
  const open = useAppStore((s) => s.usageDrawerOpen)
  const setOpen = useAppStore((s) => s.setUsageDrawerOpen)
  const activeProject = useAppStore((s) => s.activeProject)
  const usageSummary = useAppStore((s) => s.usageSummary)
  const usageEntries = useAppStore((s) => s.usageEntries)
  const scope = useAppStore((s) => s.usageScopeFilter)
  const setScope = useAppStore((s) => s.setUsageScopeFilter)
  const isLoading = useAppStore((s) => s.isLoadingUsage)
  const refreshUsage = useAppStore((s) => s.refreshUsage)
  const refreshEntries = useAppStore((s) => s.refreshUsageEntries)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  if (!open) return null

  const activeBreakdown =
    scope === 'project' && activeProject
      ? usageSummary.byModelProject
      : usageSummary.byModelGlobal

  const handleRefresh = () => {
    void refreshUsage(activeProject?.id ?? null)
    void refreshEntries(scope)
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={() => setOpen(false)}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="usage-drawer-title"
        className="relative w-full max-w-[540px] h-full border-l flex flex-col"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          boxShadow: 'var(--shadow-lg)'
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 h-14 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4" style={{ color: 'var(--accent-sky)' }} />
            <h2
              id="usage-drawer-title"
              className="text-sm font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              Usage &amp; Cost Ledger
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRefresh}
              className="p-1.5 rounded-lg transition-colors cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              title="Refresh usage"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1.5 rounded-lg transition-colors cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Monthly Budget & Cost */}
          <MonthlyBudgetSection />

          {/* Totals */}
          <div className="grid grid-cols-2 gap-3">
            <TotalsCard
              label={activeProject ? activeProject.name : 'Active Project'}
              icon={<FolderOpen className="w-3.5 h-3.5" />}
              totals={usageSummary.project}
              highlighted={scope === 'project' && Boolean(activeProject)}
            />
            <TotalsCard
              label="Global Total"
              icon={<Globe className="w-3.5 h-3.5" />}
              totals={usageSummary.global}
              highlighted={scope === 'global' || !activeProject}
            />
          </div>

          {/* Scope Filter */}
          <div className="flex items-center justify-between">
            <div
              className="inline-flex p-0.5 rounded-lg border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)'
              }}
            >
              <button
                type="button"
                disabled={!activeProject}
                onClick={() => setScope('project')}
                className="px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  backgroundColor:
                    scope === 'project' && activeProject
                      ? 'var(--accent-primary)'
                      : 'transparent',
                  color:
                    scope === 'project' && activeProject
                      ? '#FFFFFF'
                      : 'var(--text-secondary)'
                }}
              >
                Current Project
              </button>
              <button
                type="button"
                onClick={() => setScope('global')}
                className="px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer"
                style={{
                  backgroundColor:
                    scope === 'global' || !activeProject
                      ? 'var(--accent-primary)'
                      : 'transparent',
                  color:
                    scope === 'global' || !activeProject
                      ? '#FFFFFF'
                      : 'var(--text-secondary)'
                }}
              >
                All Projects
              </button>
            </div>
            <span
              className="flex items-center gap-1 text-[11px] tabular-nums"
              style={{ color: 'var(--text-muted)' }}
            >
              <Clock className="w-3 h-3" />
              Updated {new Date(usageSummary.updatedAt).toLocaleTimeString()}
            </span>
          </div>

          {/* Breakdown by Model */}
          <section
            className="rounded-xl border p-4"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)'
            }}
          >
            <h3
              className="text-xs font-semibold uppercase tracking-wider mb-2"
              style={{ color: 'var(--text-muted)' }}
            >
              Spend by Model
            </h3>
            {activeBreakdown.length === 0 ? (
              <p className="text-xs py-3" style={{ color: 'var(--text-muted)' }}>
                No usage recorded for this scope yet.
              </p>
            ) : (
              <div>
                {activeBreakdown.map((row) => (
                  <BreakdownRow key={row.modelId} row={row} />
                ))}
              </div>
            )}
          </section>

          {/* Ledger Entries Table */}
          <section
            className="rounded-xl border overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)'
            }}
          >
            <div
              className="flex items-center justify-between px-4 py-2.5 border-b"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <h3
                className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5"
                style={{ color: 'var(--text-muted)' }}
              >
                <Activity className="w-3.5 h-3.5" />
                Recent Runs ({usageEntries.length})
              </h3>
            </div>
            {usageEntries.length === 0 ? (
              <p className="text-xs p-4" style={{ color: 'var(--text-muted)' }}>
                Run history will appear here automatically as you generate content.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr
                      className="text-left border-b sticky top-0"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      <th className="py-2 px-3 font-medium">Time</th>
                      <th className="py-2 px-3 font-medium">Model</th>
                      <th className="py-2 px-3 font-medium">Usage</th>
                      <th className="py-2 px-3 font-medium text-right">Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usageEntries.map((entry) => {
                      const tok =
                        (entry.metrics.inputTokens ?? 0) +
                        (entry.metrics.outputTokens ?? 0) +
                        (entry.metrics.reasoningTokens ?? 0)
                      const usageLabel =
                        tok > 0
                          ? `${formatNum(tok)} tok`
                          : entry.metrics.imagesGenerated
                            ? `${entry.metrics.imagesGenerated} img`
                            : entry.metrics.videoSeconds
                              ? `${entry.metrics.videoSeconds.toFixed(1)}s`
                              : entry.metrics.audioMinutes
                                ? `${entry.metrics.audioMinutes.toFixed(2)}m`
                                : entry.metrics.samImages
                                  ? `${entry.metrics.samImages} seg`
                                  : '—'
                      return (
                        <tr
                          key={entry.id}
                          className="border-b last:border-b-0"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <td
                            className="py-2 px-3 whitespace-nowrap tabular-nums"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {new Date(entry.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit'
                            })}
                          </td>
                          <td className="py-2 px-3 max-w-[160px] truncate">
                            <span
                              className="font-mono text-[11px]"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {entry.modelId}
                            </span>
                          </td>
                          <td
                            className="py-2 px-3 whitespace-nowrap tabular-nums"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {usageLabel}
                          </td>
                          <td
                            className="py-2 px-3 whitespace-nowrap text-right font-semibold tabular-nums"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {formatUsd(entry.costUsd)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  )
}
