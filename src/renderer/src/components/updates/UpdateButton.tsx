import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  ArrowDownToLine,
  ChevronDown,
  ExternalLink,
  FileText,
  Loader2,
  RotateCw,
  X
} from 'lucide-react'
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

function formatPublishedDate(value: string | null): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  })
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

function ReleaseNotesModal({
  status,
  onClose,
  onInstall
}: {
  status: UpdateStatus
  onClose: () => void
  onInstall: () => void
}) {
  const published = formatPublishedDate(status.publishedAt)
  const isError = status.state === 'error'

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="release-notes-title"
    >
      <div
        className="w-full max-w-xl max-h-[80vh] flex flex-col rounded-2xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-lg)'
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-3.5 border-b flex items-start justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <FileText className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-sky)' }} />
              <h2
                id="release-notes-title"
                className="text-sm font-semibold truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {status.releaseName || `Release Notes — v${status.latestVersion}`}
              </h2>
            </div>
            <div
              className="flex items-center gap-2 text-xs flex-wrap"
              style={{ color: 'var(--text-muted)' }}
            >
              <span className="font-mono tabular-nums">
                v{status.currentVersion} → v{status.latestVersion}
              </span>
              <span>•</span>
              <span>{getUpdateModeLabel(status.updateMode)}</span>
              {published && (
                <>
                  <span>•</span>
                  <span>{published}</span>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close release notes"
            className="p-1.5 rounded-lg cursor-pointer transition-colors hover:opacity-80 shrink-0"
            style={{ color: 'var(--text-secondary)', backgroundColor: 'var(--bg-hover)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isError && status.error && (
            <div
              className="mb-3 rounded-lg border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--status-error-soft)',
                borderColor: 'rgba(239, 68, 68, 0.4)',
                color: 'var(--status-error)'
              }}
            >
              Previous update attempt failed: {status.error}
            </div>
          )}
          {status.releaseNotes && status.releaseNotes.trim().length > 0 ? (
            <div className="muse-markdown">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{status.releaseNotes}</ReactMarkdown>
            </div>
          ) : (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              No release notes were provided for v{status.latestVersion}.
            </p>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-5 py-3 border-t flex items-center justify-between gap-2 shrink-0 flex-wrap"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)'
          }}
        >
          <div>
            {status.releaseUrl && (
              <a
                href={status.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium hover:underline"
                style={{ color: 'var(--accent-sky)' }}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open on GitHub
              </a>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                onClose()
                onInstall()
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer transition-opacity hover:opacity-90"
              style={{
                backgroundColor: isError ? 'var(--status-error)' : 'var(--accent-primary)'
              }}
            >
              {isError ? (
                <RotateCw className="w-3.5 h-3.5" />
              ) : (
                <ArrowDownToLine className="w-3.5 h-3.5" />
              )}
              {isError ? 'Retry Update' : `Update to v${status.latestVersion}`}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

export function UpdateButton() {
  const updateStatus = useAppStore((s) => s.updateStatus)
  const installUpdate = useAppStore((s) => s.installUpdate)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [menuCoords, setMenuCoords] = useState<{ top: number; right: number } | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    if (!menuOpen) {
      setMenuCoords(null)
      return
    }
    const updatePosition = () => {
      const el = containerRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      setMenuCoords({
        top: rect.bottom + 6,
        right: Math.max(8, window.innerWidth - rect.right)
      })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, { capture: true, passive: true })
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, { capture: true })
    }
  }, [menuOpen])

  useEffect(() => {
    if (!menuOpen) return
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (containerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return
      }
      setMenuOpen(false)
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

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

  const isError = state === 'error'
  const primaryLabel = isError ? 'Retry Update' : `Update v${latestVersion}`
  const menuPrimaryLabel = isError ? 'Retry Update' : `Update to v${latestVersion}`

  return (
    <div ref={containerRef} className="relative shrink-0">
      <div
        className="flex items-stretch h-8 rounded-full overflow-hidden border transition-all"
        style={
          isError
            ? {
                backgroundColor: 'var(--status-error-soft)',
                borderColor: 'rgba(239, 68, 68, 0.45)',
                color: 'var(--status-error)'
              }
            : {
                background:
                  'linear-gradient(135deg, var(--accent-primary) 0%, var(--accent-sky) 70%, #059669 100%)',
                borderColor: 'transparent',
                color: '#FFFFFF',
                boxShadow: '0 2px 10px var(--accent-soft)'
              }
        }
      >
        <button
          type="button"
          onClick={() => {
            setMenuOpen(false)
            void installUpdate()
          }}
          title={tooltip}
          aria-label={isError ? 'Retry update' : `Update to Muse Studio v${latestVersion}`}
          className="flex items-center gap-1.5 pl-3 pr-2.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-opacity hover:opacity-90"
        >
          {isError ? (
            <RotateCw className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="tabular-nums">{primaryLabel}</span>
        </button>

        <span
          aria-hidden="true"
          className="w-px my-1.5 shrink-0"
          style={{
            backgroundColor: isError ? 'rgba(239, 68, 68, 0.35)' : 'rgba(255, 255, 255, 0.3)'
          }}
        />

        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-label="Update options"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Update options"
          className="flex items-center justify-center px-2 cursor-pointer transition-opacity hover:opacity-90"
        >
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {menuOpen &&
        menuCoords &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="fixed z-[65] w-52 rounded-xl border py-1 overflow-hidden"
            style={{
              top: menuCoords.top,
              right: menuCoords.right,
              maxWidth: 'calc(100vw - 16px)',
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-md)'
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                void installUpdate()
              }}
              className="w-full px-3 py-2 flex items-center gap-2 text-xs font-medium text-left cursor-pointer transition-colors hover:opacity-90"
              style={{
                color: isError ? 'var(--status-error)' : 'var(--text-primary)'
              }}
            >
              {isError ? (
                <RotateCw className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-sky)' }} />
              )}
              <span>{menuPrimaryLabel}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                setNotesOpen(true)
              }}
              className="w-full px-3 py-2 flex items-center gap-2 text-xs font-medium text-left cursor-pointer transition-colors hover:opacity-90"
              style={{ color: 'var(--text-secondary)' }}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>View Release Notes</span>
            </button>
          </div>,
          document.body
        )}

      {notesOpen && (
        <ReleaseNotesModal
          status={updateStatus}
          onClose={() => setNotesOpen(false)}
          onInstall={() => void installUpdate()}
        />
      )}
    </div>
  )
}
