import { Activity, Lock } from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'

function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0.00'
  if (amount < 0.01) return `$${amount.toFixed(4)}`
  if (amount < 1) return `$${amount.toFixed(3)}`
  return `$${amount.toFixed(2)}`
}

function formatLimitCompact(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0'
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0%'
  return Number.isInteger(value) ? `${value}%` : `${value.toFixed(1)}%`
}

function formatCompactCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return `${Math.round(n)}`
}

function getBudgetColor(percentUsed: number): {
  bar: string
  text: string
  bg: string
} {
  if (percentUsed >= 100) {
    return {
      bar: 'var(--status-error)',
      text: 'var(--status-error)',
      bg: 'var(--status-error-soft)'
    }
  }
  if (percentUsed >= 80) {
    return {
      bar: 'var(--status-warning)',
      text: 'var(--status-warning)',
      bg: 'var(--status-warning-soft)'
    }
  }
  return {
    bar: 'var(--accent-primary)',
    text: 'var(--accent-sky)',
    bg: 'var(--accent-soft)'
  }
}

export function UsagePill() {
  const usageSummary = useAppStore((s) => s.usageSummary)
  const activeProject = useAppStore((s) => s.activeProject)
  const setUsageDrawerOpen = useAppStore((s) => s.setUsageDrawerOpen)

  const globalTotals = usageSummary.global
  const projectTotals = usageSummary.project
  const monthly = usageSummary.monthly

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

  const totalTokens =
    globalTotals.inputTokens + globalTotals.outputTokens + globalTotals.reasoningTokens
  const projectTokens = projectTotals
    ? projectTotals.inputTokens + projectTotals.outputTokens + projectTotals.reasoningTokens
    : 0

  const displayTokens = activeProject && projectTotals ? projectTokens : totalTokens
  const displayUnits = activeProject && projectTotals ? projectTotals : globalTotals

  const unitSummary =
    displayTokens > 0
      ? `${formatCompactCount(displayTokens)} tok`
      : displayUnits.imagesGenerated > 0
        ? `${displayUnits.imagesGenerated} img`
        : displayUnits.videoSeconds > 0
          ? `${displayUnits.videoSeconds.toFixed(0)}s vid`
          : '0 tok'

  const tooltipLines = [
    `Month (${monthly.monthKey}): ${formatUsd(monthly.effectiveCostUsd)}${
      hasLimit ? ` / ${formatUsd(monthly.limitUsd!)} (${formatPercent(percentUsed!)})` : ''
    }`,
    isBlocked
      ? 'BLOCKED locally: API calls paused until limit is raised/cleared or next month (not a server-side API restriction)'
      : null,
    activeProject && projectTotals
      ? `Project (${activeProject.name}): ${formatUsd(projectTotals.costUsd)}`
      : null,
    `All-time global: ${formatUsd(globalTotals.costUsd)}`,
    'Click to view usage ledger & configure monthly budget'
  ].filter(Boolean)

  return (
    <button
      type="button"
      onClick={() => setUsageDrawerOpen(true)}
      title={tooltipLines.join('\n')}
      className="group relative overflow-hidden flex items-center gap-2 h-8 px-2.5 rounded-lg border text-xs transition-colors cursor-pointer whitespace-nowrap"
      style={{
        backgroundColor: isBlocked ? 'var(--status-error-soft)' : 'var(--bg-elevated)',
        borderColor:
          isBlocked || (percentUsed !== null && percentUsed >= 100)
            ? 'var(--status-error)'
            : percentUsed !== null && percentUsed >= 80
              ? 'var(--status-warning)'
              : 'var(--border-subtle)',
        color: 'var(--text-primary)'
      }}
    >
      {isBlocked ? (
        <Lock
          className="w-3.5 h-3.5 shrink-0"
          style={{ color: 'var(--status-error)' }}
        />
      ) : (
        <Activity
          className="w-3.5 h-3.5 shrink-0"
          style={{ color: budgetColors ? budgetColors.text : 'var(--accent-sky)' }}
        />
      )}

      {hasLimit && percentUsed !== null && budgetColors ? (
        <span className="flex items-center gap-1.5 tabular-nums">
          {activeProject && projectTotals && (
            <>
              <span className="hidden lg:inline" style={{ color: 'var(--text-muted)' }}>
                Proj
              </span>
              <span className="hidden lg:inline font-medium" style={{ color: 'var(--text-secondary)' }}>
                {formatUsd(projectTotals.costUsd)}
              </span>
              <span className="hidden lg:inline" style={{ color: 'var(--border-strong)' }}>
                ·
              </span>
            </>
          )}
          <span className="font-semibold">{formatUsd(monthly.effectiveCostUsd)}</span>
          <span style={{ color: 'var(--text-muted)' }}>/</span>
          <span style={{ color: 'var(--text-secondary)' }}>
            {formatLimitCompact(monthly.limitUsd!)}
          </span>
          <span
            className="px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums"
            style={{
              backgroundColor: budgetColors.bg,
              color: budgetColors.text
            }}
          >
            {isBlocked ? `${formatPercent(percentUsed)} · Blocked` : formatPercent(percentUsed)}
          </span>
        </span>
      ) : activeProject && projectTotals ? (
        <span className="flex items-center gap-1.5 tabular-nums">
          <span style={{ color: 'var(--text-muted)' }}>Proj</span>
          <span className="font-semibold">{formatUsd(projectTotals.costUsd)}</span>
          <span style={{ color: 'var(--border-strong)' }}>·</span>
          <span style={{ color: 'var(--text-muted)' }}>Mo</span>
          <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
            {formatUsd(monthly.effectiveCostUsd)}
          </span>
        </span>
      ) : (
        <span className="flex items-center gap-1.5 tabular-nums">
          <span style={{ color: 'var(--text-muted)' }}>Mo</span>
          <span className="font-semibold">{formatUsd(monthly.effectiveCostUsd)}</span>
        </span>
      )}

      {!hasLimit && (
        <span
          className="hidden xl:inline-block px-1.5 py-0.5 rounded text-[11px] tabular-nums"
          style={{
            backgroundColor: 'var(--accent-soft)',
            color: 'var(--accent-sky)'
          }}
        >
          {unitSummary}
        </span>
      )}

      {hasLimit && budgetColors && (
        <span
          aria-hidden="true"
          className="absolute left-0 right-0 bottom-0 h-[2px]"
          style={{ backgroundColor: 'var(--border-subtle)' }}
        >
          <span
            className="block h-full transition-all duration-300"
            style={{
              width: `${clampedBarPercent}%`,
              backgroundColor: budgetColors.bar
            }}
          />
        </span>
      )}
    </button>
  )
}
