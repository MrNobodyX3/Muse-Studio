import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Eye,
  EyeOff,
  FileCode2,
  Info,
  Loader2,
  RotateCcw,
  Save,
  Sparkles,
  X
} from 'lucide-react'
import type { InternalPromptId, InternalPromptInfo } from '@shared/internalPrompts'
import type { StudioMode } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'

function isPromptVisibleForStudio(id: InternalPromptId, studio: StudioMode): boolean {
  switch (studio) {
    case 'mixed':
      return id === 'mixed-spark'
    case 'image':
      return id === 'prompt-refiner-image'
    case 'video':
      return id === 'prompt-refiner-video'
    case 'segment':
      return id === 'prompt-refiner-segment'
    case 'voice':
      return id === 'prompt-refiner-voice'
    case 'reasoning':
      return id !== 'mixed-spark'
  }
}

let pendingFocusPromptId: InternalPromptId | null = null

/**
 * Request that InternalPromptsModal scroll to and highlight a specific prompt
 * the next time it opens.
 */
export function requestFocusInternalPrompt(id: InternalPromptId): void {
  pendingFocusPromptId = id
}

interface PromptCardProps {
  prompt: InternalPromptInfo
  isSaving: boolean
  isHighlighted?: boolean
  onSave: (id: InternalPromptId, content: string, baseVersion: number) => Promise<boolean>
  onReset: (id: InternalPromptId) => Promise<boolean>
}

function InternalPromptCard({
  prompt,
  isSaving,
  isHighlighted = false,
  onSave,
  onReset
}: PromptCardProps) {
  const activeText = prompt.isCustomized
    ? (prompt.customEntry?.content ?? prompt.defaultTemplate)
    : prompt.defaultTemplate

  const [draft, setDraft] = useState(activeText)
  const [showDefault, setShowDefault] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)

  // Sync draft when stored prompt changes (e.g. after save/reset/refresh)
  useEffect(() => {
    setDraft(activeText)
    if (!prompt.isCustomized) {
      setShowDefault(false)
      setConfirmReset(false)
    }
  }, [activeText, prompt.isCustomized])

  const hasUnsavedChanges = draft !== activeText
  const canSave = hasUnsavedChanges && draft.trim().length > 0 && !isSaving

  const handleSave = async () => {
    if (!canSave) return
    await onSave(prompt.id, draft, prompt.version)
  }

  const handleConfirmReset = async () => {
    const ok = await onReset(prompt.id)
    if (ok) {
      setConfirmReset(false)
      setShowDefault(false)
    }
  }

  return (
    <section
      id={`internal-prompt-card-${prompt.id}`}
      className="rounded-xl border p-4 space-y-3 transition-shadow"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: isHighlighted
          ? 'var(--accent-sky)'
          : prompt.isCustomized
            ? 'var(--accent-border)'
            : 'var(--border-subtle)',
        boxShadow: isHighlighted ? '0 0 0 2px var(--accent-soft)' : undefined
      }}
    >
      {/* Card Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              {prompt.title}
            </h3>

            {prompt.isCustomized ? (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-sky)'
                }}
              >
                Customized
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--status-success-soft)',
                  color: 'var(--status-success)'
                }}
              >
                Default
              </span>
            )}

            {prompt.hasNewerDefault && (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--status-warning-soft)',
                  color: 'var(--status-warning)'
                }}
              >
                Newer default available (v{prompt.version})
              </span>
            )}

            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)'
              }}
            >
              <Sparkles className="w-3 h-3" />
              {prompt.modelScope}
            </span>
          </div>

          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {prompt.description}
          </p>
        </div>
      </div>

      {/* Placeholders */}
      {prompt.placeholders.length > 0 && (
        <div
          className="rounded-lg border p-2.5 space-y-1.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            Available placeholders (injected automatically at runtime):
          </div>
          <div className="flex flex-col gap-1">
            {prompt.placeholders.map((ph) => (
              <div key={ph.token} className="flex items-baseline gap-2 text-xs">
                <code
                  className="px-1.5 py-0.5 rounded font-mono text-[11px] shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--accent-sky)',
                    border: '1px solid var(--border-subtle)'
                  }}
                >
                  {ph.token}
                </code>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {ph.description}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Editable Prompt Textarea */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <label
            htmlFor={`prompt-editor-${prompt.id}`}
            className="font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            System Prompt Template
          </label>
          {prompt.isCustomized && prompt.customEntry?.updatedAt && (
            <span style={{ color: 'var(--text-muted)' }}>
              Last customized: {new Date(prompt.customEntry.updatedAt).toLocaleString()}
            </span>
          )}
        </div>
        <textarea
          id={`prompt-editor-${prompt.id}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={10}
          spellCheck={false}
          className="w-full rounded-lg border p-3 font-mono text-xs leading-relaxed outline-none resize-y min-h-[160px]"
          style={{
            backgroundColor: 'var(--bg-input)',
            borderColor: hasUnsavedChanges ? 'var(--accent-border)' : 'var(--border-subtle)',
            color: 'var(--text-primary)'
          }}
        />
      </div>

      {/* View Built-in Default Toggle */}
      {prompt.isCustomized && showDefault && (
        <div
          className="rounded-lg border p-3 space-y-1.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Built-in Default (v{prompt.version})
            </span>
          </div>
          <pre
            className="font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words overflow-x-auto max-h-56 overflow-y-auto p-2 rounded border"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)'
            }}
          >
            {prompt.defaultTemplate}
          </pre>
        </div>
      )}

      {/* In-modal Reset Confirmation Warning */}
      {confirmReset && (
        <div
          className="rounded-xl border p-3 space-y-2.5"
          style={{
            backgroundColor: 'var(--status-warning-soft)',
            borderColor: 'var(--status-warning)'
          }}
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="w-4 h-4 shrink-0 mt-0.5"
              style={{ color: 'var(--status-warning)' }}
            />
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              Resetting will permanently lose your custom prompt and restore the latest built-in
              default (v{prompt.version}). Uncustomized prompts automatically update to the latest
              default.
            </p>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              disabled={isSaving}
              className="h-7 px-3 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmReset()}
              disabled={isSaving}
              className="h-7 px-3 rounded-lg text-xs font-medium text-white cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              style={{
                backgroundColor: 'var(--status-error)'
              }}
            >
              {isSaving && <Loader2 className="w-3 h-3 animate-spin" />}
              Confirm Reset
            </button>
          </div>
        </div>
      )}

      {/* Action Footer */}
      <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
        <div className="flex items-center gap-2">
          {prompt.isCustomized && (
            <button
              type="button"
              onClick={() => setShowDefault((v) => !v)}
              className="h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              {showDefault ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showDefault ? 'Hide Default' : 'View Default'}
            </button>
          )}

          {hasUnsavedChanges && (
            <button
              type="button"
              onClick={() => setDraft(activeText)}
              disabled={isSaving}
              className="h-8 px-2.5 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              Discard Edits
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {prompt.isCustomized && !confirmReset && (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              disabled={isSaving}
              className="h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)'
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to Default
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!canSave}
            className="h-8 px-3.5 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            style={{
              backgroundColor: 'var(--accent-primary)'
            }}
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            Save Custom Prompt
          </button>
        </div>
      </div>
    </section>
  )
}

export function InternalPromptsModal() {
  const open = useAppStore((s) => s.internalPromptsModalOpen)
  const setOpen = useAppStore((s) => s.setInternalPromptsModalOpen)
  const activeStudio = useAppStore((s) => s.activeStudio)
  const internalPrompts = useAppStore((s) => s.internalPrompts)
  const isLoading = useAppStore((s) => s.isLoadingInternalPrompts)
  const isSaving = useAppStore((s) => s.isSavingInternalPrompt)
  const saveCustomInternalPrompt = useAppStore((s) => s.saveCustomInternalPrompt)
  const resetInternalPrompt = useAppStore((s) => s.resetInternalPrompt)
  const [highlightedId, setHighlightedId] = useState<InternalPromptId | null>(null)

  const visiblePrompts = internalPrompts.filter((p) =>
    isPromptVisibleForStudio(p.id, activeStudio)
  )

  useEffect(() => {
    if (!open) {
      setHighlightedId(null)
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  useEffect(() => {
    if (!open || !pendingFocusPromptId) return
    const targetId = pendingFocusPromptId
    if (!visiblePrompts.some((p) => p.id === targetId)) return

    pendingFocusPromptId = null
    setHighlightedId(targetId)

    const rafId = requestAnimationFrame(() => {
      document
        .getElementById(`internal-prompt-card-${targetId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
    const timer = window.setTimeout(() => {
      setHighlightedId((curr) => (curr === targetId ? null : curr))
    }, 2500)

    return () => {
      cancelAnimationFrame(rafId)
      window.clearTimeout(timer)
    }
  }, [open, visiblePrompts])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={() => setOpen(false)}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="internal-prompts-modal-title"
        className="relative w-full max-w-3xl max-h-[88vh] rounded-2xl border overflow-hidden flex flex-col"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-lg)'
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 border-b shrink-0"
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
              <FileCode2 className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="internal-prompts-modal-title"
                className="text-sm font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                Internal Prompts (Reasoning Models)
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                View, edit, or reset system prompts used by reasoning (resonant) models
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close internal prompts"
            className="h-8 w-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Update Policy Info Banner */}
          <div
            className="rounded-xl border px-3.5 py-2.5 flex items-start gap-2.5 text-xs"
            style={{
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--accent-border)',
              color: 'var(--text-primary)'
            }}
          >
            <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent-sky)' }} />
            <p className="leading-relaxed">
              Uncustomized prompts automatically update to the latest built-in default on app
              updates. Custom prompts are preserved across updates.
            </p>
          </div>

          {isLoading && internalPrompts.length === 0 ? (
            <div
              className="py-12 flex items-center justify-center gap-2 text-xs"
              style={{ color: 'var(--text-muted)' }}
            >
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading internal prompts...
            </div>
          ) : (
            <div className="space-y-4">
              {visiblePrompts.map((prompt) => (
                <InternalPromptCard
                  key={prompt.id}
                  prompt={prompt}
                  isSaving={isSaving}
                  isHighlighted={highlightedId === prompt.id}
                  onSave={saveCustomInternalPrompt}
                  onReset={resetInternalPrompt}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
