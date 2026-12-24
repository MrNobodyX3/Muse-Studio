import { ArrowDownToLine, Loader2, RotateCw } from 'lucide-react'
import type { UpdateStatus } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'

function getFirstReleaseNoteLine(notes: string | null): string | null {
  if (!notes) return null
  const firstLine = notes
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, '').replace(/^[-*]\s*/, '').trim())
    .find((line) => line.length > 0)
  if (!firstLine) return null
  return firstLine.length > 120 ? `${firstLine.slice(0, 117)}...` : firstLine
}

function getUpdateModeLabel(mode: UpdateStatus['updateMode']): string {
  switch (mode) {
    case 'installer':
      return 'Windows installer'
    case 'git':
      return 'Git pull & rebuild'
    case 'external':
      return 'GitHub release page'
  }
}

function buildTooltip(status: UpdateStatus): string {
  const lines: string[] = []
  if (status.latestVersion) {
    lines.push(`Muse Studio v${status.currentVersion} -> v${status.latestVersion}`)
  } else {
    lines.push(`Muse Studio v${status.currentVersion}`)
  }
  lines.push(`Update mode: ${getUpdateModeLabel(status.updateMode)}`)

  const firstNote = getFirstReleaseNoteLine(status.releaseNotes)
  if (firstNote) {
    lines.push(firstNote)
  }

  if (status.state === 'error' && status.error) {
    lines.push(`Error: ${status.error}`)
  } else if (status.statusMessage) {
    lines.push(status.statusMessage)
  }

  return lines.join('\n')
}

export function UpdateButton() {
  const updateStatus = useAppStore((s) => s.updateStatus)
  const installUpdate = useAppStore((s) => s.installUpdate)

  if (!updateStatus) return null

  const { state, latestVersion, progressPercent, statusMessage } = updateStatus

  if (
    state === 'idle' ||
    state === 'checking' ||
    state === 'up_to_date' ||
    (state === 'error' && (!latestVersion || latestVersion === updateStatus.currentVersion))
  ) {
    return null
  }

  const tooltip = buildTooltip(updateStatus)
  const pct =
    typeof progressPercent === 'number'
      ? Math.max(0, Math.min(100, Math.round(progressPercent)))
      : null

  if (state === 'downloading') {
    const label = pct !== null ? `Downloading ${pct}%` : statusMessage || 'Updating...'
    return (
      <button
        type="button"
        disabled
        title={tooltip}
        aria-label={label}
        className="relative overflow-hidden flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 tabular-nums cursor-wait"
        style={{
          backgroundColor: 'var(--accent-soft)',
          borderColor: 'var(--accent-border)',
          color: 'var(--accent-sky)'
        }}
      >
        <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
        <span>{label}</span>
        {pct !== null && (
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-0 h-[2px] transition-all duration-150"
            style={{
              width: `${pct}%`,
              background: 'linear-gradient(90deg, var(--accent-primary) 0%, var(--accent-cyan) 100%)'
            }}
          />
        )}
      </button>
    )
  }

  if (state === 'installing') {
    const label = statusMessage || 'Installing...'
    return (
      <button
        type="button"
        disabled
        title={tooltip}
        aria-label={label}
        className="flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 cursor-wait"
        style={{
          backgroundColor: 'var(--status-success-soft)',
          borderColor: 'rgba(16, 185, 129, 0.4)',
          color: 'var(--status-success)'
        }}
      >
        <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
        <span>{label}</span>
      </button>
    )
  }

  if (state === 'error') {
    return (
      <button
        type="button"
        onClick={() => void installUpdate()}
        title={tooltip}
        aria-label="Retry update"
        className="flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-semibold whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 cursor-pointer"
        style={{
          backgroundColor: 'var(--status-error-soft)',
          borderColor: 'rgba(239, 68, 68, 0.45)',
          color: 'var(--status-error)'
        }}
      >
        <RotateCw className="w-3.5 h-3.5 shrink-0" />
        <span>Retry Update</span>
      </button>
    )
  }

  // state === 'available'
  return (
    <button
      type="button"
      onClick={() => void installUpdate()}
      title={tooltip}
      aria-label={`Update to Muse Studio v${latestVersion}`}
      className="flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-all hover:brightness-110 active:scale-[0.98] cursor-pointer"
      style={{
        background: 'linear-gradient(135deg, #0064E0 0%, #0081FB 70%, #059669 100%)',
        boxShadow: '0 2px 10px rgba(0, 129, 251, 0.35)'
      }}
    >
      <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
      <span className="tabular-nums">Update v{latestVersion}</span>
    </button>
  )
}
