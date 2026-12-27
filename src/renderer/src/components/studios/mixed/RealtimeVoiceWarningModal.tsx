import { useEffect, useState } from 'react'
import { AlertTriangle, Mic, X } from 'lucide-react'

interface RealtimeVoiceWarningModalProps {
  open: boolean
  onConfirm: (dontShowAgain: boolean) => void
  onCancel: () => void
}

/**
 * Confirmation modal shown before opening Muse Realtime Voice in Mixed Studio,
 * informing the user of per-minute voice pricing and optional delegated model billing.
 */
export function RealtimeVoiceWarningModal({
  open,
  onConfirm,
  onCancel
}: RealtimeVoiceWarningModalProps) {
  const [dontShowAgain, setDontShowAgain] = useState(false)

  useEffect(() => {
    if (!open) {
      setDontShowAgain(false)
      return
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onCancel])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={onCancel}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="realtime-voice-warning-title"
        className="relative w-full max-w-md rounded-2xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-lg)'
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{
                backgroundColor: 'var(--status-warning-soft)',
                color: 'var(--status-warning)'
              }}
            >
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="realtime-voice-warning-title"
                className="text-sm font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                Muse Realtime Voice Pricing
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                muse-realtime-voice-1.0
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div
            className="rounded-xl border p-3.5 space-y-2 text-xs"
            style={{
              backgroundColor: 'var(--status-warning-soft)',
              borderColor: 'rgba(245, 158, 11, 0.35)'
            }}
          >
            <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              Active voice sessions are billed at{' '}
              <span className="font-mono tabular-nums">$0.02/min</span>{' '}
              <span className="font-normal" style={{ color: 'var(--text-secondary)' }}>
                ($1.20/hour)
              </span>
              .
            </div>
            <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Audio streaming begins once you start a live session and continues until you stop
              the session. Delegated text model tokens (if any) are
              billed separately.
            </p>
          </div>

          <label className="flex items-center gap-2.5 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="w-4 h-4 rounded accent-[var(--accent-primary)] cursor-pointer"
            />
            <span style={{ color: 'var(--text-secondary)' }}>
              Do not show this message again
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onConfirm(dontShowAgain)}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-95"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <Mic className="w-3.5 h-3.5" />
              Start Voice
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
