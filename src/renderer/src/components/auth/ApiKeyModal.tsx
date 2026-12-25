import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  Wifi,
  X
} from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'

/**
 * Strict write-only API key modal.
 * Security invariants:
 * - Never prefills any stored value.
 * - Never renders a reveal/eye toggle.
 * - Never displays stored key prefix, suffix, mask, or character length.
 * - Always clears local React state immediately on submit or close.
 */
export function ApiKeyModal() {
  const open = useAppStore((s) => s.apiKeyModalOpen)
  const setOpen = useAppStore((s) => s.setApiKeyModalOpen)
  const keyStatus = useAppStore((s) => s.keyStatus)
  const connectionTest = useAppStore((s) => s.connectionTest)
  const isTestingConnection = useAppStore((s) => s.isTestingConnection)
  const replaceApiKey = useAppStore((s) => s.replaceApiKey)
  const clearApiKey = useAppStore((s) => s.clearApiKey)
  const testConnection = useAppStore((s) => s.testConnection)

  const [newKeyValue, setNewKeyValue] = useState('')
  const [showReplaceInput, setShowReplaceInput] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const resetLocalState = () => {
    setNewKeyValue('')
    setShowReplaceInput(false)
    setConfirmRemove(false)
    setFormError(null)
    setSubmitting(false)
  }

  useEffect(() => {
    if (!open) {
      resetLocalState()
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        resetLocalState()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  if (!open) return null

  const needsEntry = !keyStatus.configured || showReplaceInput || keyStatus.state === 'corrupted'

  const handleClose = () => {
    resetLocalState()
    setOpen(false)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = newKeyValue.trim()
    // Clear input state immediately regardless of outcome
    setNewKeyValue('')
    setFormError(null)

    if (!trimmed) {
      setFormError('Please paste a Meta Model API key before saving.')
      return
    }

    setSubmitting(true)
    try {
      const res = await replaceApiKey(trimmed)
      if (!res.ok) {
        setFormError(res.message ?? 'Could not save API key.')
      } else {
        setShowReplaceInput(false)
        setConfirmRemove(false)
      }
    } finally {
      setNewKeyValue('')
      setSubmitting(false)
    }
  }

  const handleClear = async () => {
    setSubmitting(true)
    setFormError(null)
    try {
      const res = await clearApiKey()
      if (!res.ok) {
        setFormError(res.message ?? 'Could not remove API key.')
      } else {
        setConfirmRemove(false)
        setShowReplaceInput(false)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={handleClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="api-key-modal-title"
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
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-sky)'
              }}
            >
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="api-key-modal-title"
                className="text-sm font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                Meta Model API Key
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Write-only secure credential vault
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Status Banner */}
          {keyStatus.state === 'configured' && (
            <div
              className="rounded-xl border p-3.5 flex items-start gap-2.5"
              style={{
                backgroundColor: 'var(--status-success-soft)',
                borderColor: 'rgba(16, 185, 129, 0.3)'
              }}
            >
              <ShieldCheck
                className="w-4 h-4 mt-0.5 shrink-0"
                style={{ color: 'var(--status-success)' }}
              />
              <div className="text-xs space-y-0.5">
                <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  API key is securely stored (Windows DPAPI)
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  {keyStatus.updatedAt
                    ? `Last updated: ${new Date(keyStatus.updatedAt).toLocaleString()}`
                    : 'Stored encrypted outside your project folders.'}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Once saved, keys cannot be viewed or revealed.
                </div>
              </div>
            </div>
          )}

          {keyStatus.state === 'corrupted' && (
            <div
              className="rounded-xl border p-3.5 flex items-start gap-2.5"
              style={{
                backgroundColor: 'var(--status-error-soft)',
                borderColor: 'rgba(239, 68, 68, 0.35)'
              }}
            >
              <AlertTriangle
                className="w-4 h-4 mt-0.5 shrink-0"
                style={{ color: 'var(--status-error)' }}
              />
              <div className="text-xs">
                <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  Stored key could not be decrypted.
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  Please enter a new Meta Model API key below to replace it.
                </div>
              </div>
            </div>
          )}

          {keyStatus.state === 'unavailable' && (
            <div
              className="rounded-xl border p-3.5 flex items-start gap-2.5"
              style={{
                backgroundColor: 'var(--status-warning-soft)',
                borderColor: 'rgba(245, 158, 11, 0.35)'
              }}
            >
              <AlertTriangle
                className="w-4 h-4 mt-0.5 shrink-0"
                style={{ color: 'var(--status-warning)' }}
              />
              <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {keyStatus.message ||
                  'OS encryption backend is unavailable. Key storage is disabled for safety.'}
              </div>
            </div>
          )}

          {/* Action buttons when key is configured and not replacing */}
          {keyStatus.configured && !showReplaceInput && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void testConnection()}
                disabled={isTestingConnection || submitting}
                className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)'
                }}
              >
                {isTestingConnection ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wifi className="w-3.5 h-3.5" />
                )}
                Test Connection
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewKeyValue('')
                  setConfirmRemove(false)
                  setShowReplaceInput(true)
                }}
                disabled={submitting}
                className="h-8 px-3 rounded-lg text-xs font-medium cursor-pointer text-white"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                Replace Key
              </button>
              <button
                type="button"
                onClick={() => setConfirmRemove(true)}
                disabled={submitting}
                className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border cursor-pointer ml-auto"
                style={{
                  borderColor: 'rgba(239, 68, 68, 0.35)',
                  color: 'var(--status-error)',
                  backgroundColor: 'var(--status-error-soft)'
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Key
              </button>
            </div>
          )}

          {/* Confirmation for removing stored key */}
          {confirmRemove && (
            <div
              className="rounded-xl border p-3.5 space-y-2.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'rgba(239, 68, 68, 0.35)'
              }}
            >
              <p className="text-xs" style={{ color: 'var(--text-primary)' }}>
                Remove the stored API key from this computer?
              </p>
              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setConfirmRemove(false)}
                  className="h-7 px-3 rounded-lg text-xs border cursor-pointer"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleClear()}
                  disabled={submitting}
                  className="h-7 px-3 rounded-lg text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--status-error)' }}
                >
                  Remove Key
                </button>
              </div>
            </div>
          )}

          {/* Strict Write-Only Password Form (no reveal toggle, no prefill) */}
          {needsEntry && (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="muse-api-key-input"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {keyStatus.configured ? 'Enter replacement API key' : 'Enter Meta Model API key'}
                </label>
                <input
                  id="muse-api-key-input"
                  type="password"
                  value={newKeyValue}
                  onChange={(e) => setNewKeyValue(e.target.value)}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder="Enter Meta Model API key (LLM_...)"
                  className="w-full h-9 px-3 rounded-lg border text-xs font-mono focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)'
                  }}
                />
              </div>

              {formError && (
                <p className="text-xs" style={{ color: 'var(--status-error)' }}>
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2">
                {keyStatus.configured && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewKeyValue('')
                      setShowReplaceInput(false)
                      setFormError(null)
                    }}
                    className="h-8 px-3 rounded-lg text-xs border cursor-pointer"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting || keyStatus.state === 'unavailable'}
                  className="flex items-center gap-1.5 h-8 px-4 rounded-lg text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {keyStatus.configured ? 'Save Replacement Key' : 'Save Key'}
                </button>
              </div>
            </form>
          )}

          {/* Connection test feedback */}
          {connectionTest && (
            <div
              className="rounded-xl border p-3 flex items-start gap-2 text-xs"
              style={{
                backgroundColor: connectionTest.connected
                  ? 'var(--status-success-soft)'
                  : 'var(--status-error-soft)',
                borderColor: connectionTest.connected
                  ? 'rgba(16, 185, 129, 0.3)'
                  : 'rgba(239, 68, 68, 0.3)'
              }}
            >
              {connectionTest.connected ? (
                <CheckCircle2
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{ color: 'var(--status-success)' }}
                />
              ) : (
                <AlertTriangle
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{ color: 'var(--status-error)' }}
                />
              )}
              <div>
                <div style={{ color: 'var(--text-primary)' }}>{connectionTest.message}</div>
                {connectionTest.connected && (
                  <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {connectionTest.modelCount !== undefined
                      ? `${connectionTest.modelCount} models available`
                      : ''}
                    {connectionTest.latencyMs !== undefined
                      ? ` · ${Math.round(connectionTest.latencyMs)} ms`
                      : ''}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
