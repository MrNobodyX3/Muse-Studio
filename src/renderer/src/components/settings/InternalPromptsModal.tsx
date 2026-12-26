import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  AudioLines,
  Clapperboard,
  Eye,
  EyeOff,
  FileCode2,
  Image as ImageIcon,
  Info,
  Loader2,
  RotateCcw,
  Save,
  Scan,
  Sparkles,
  X
} from 'lucide-react'
import {
  getPromptRefinerIdForStudio,
  type InternalPromptId,
  type InternalPromptInfo
} from '@shared/internalPrompts'
import type { StudioMode } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'

interface ModalityTabConfig {
  id: InternalPromptId
  label: string
  icon: React.ComponentType<{ className?: string }>
}

const MODALITY_TABS: readonly ModalityTabConfig[] = [
  { id: 'prompt-refiner-image', label: 'Image', icon: ImageIcon },
  { id: 'prompt-refiner-video', label: 'Video', icon: Clapperboard },
  { id: 'prompt-refiner-segment', label: 'Segment', icon: Scan },
  { id: 'prompt-refiner-voice', label: 'Voice', icon: AudioLines }
]

const MIXED_TAB: ModalityTabConfig = {
  id: 'mixed-spark',
  label: 'Mixed',
  icon: Sparkles
}

function resolveDefaultPromptId(studio: StudioMode): InternalPromptId {
  if (studio === 'mixed') return 'mixed-spark'
  return getPromptRefinerIdForStudio(studio)
}

let pendingFocusPromptId: InternalPromptId | null = null

/**
 * Request that InternalPromptsModal scroll to and highlight a specific prompt
 * the next time it opens.
 */
export function requestFocusInternalPrompt(id: InternalPromptId): void {
  pendingFocusPromptId = id
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Highlight only exact parameter tokens from `allowedTokens` without adding
 * horizontal padding, borders, or bolding that would shift character widths.
 */
function renderHighlightedPrompt(text: string, allowedTokens: readonly string[]): ReactNode {
  if (!text || allowedTokens.length === 0) return text

  const tokenSet = new Set(allowedTokens)
  const pattern = new RegExp(
    `(${allowedTokens
      .slice()
      .sort((a, b) => b.length - a.length)
      .map(escapeRegExp)
      .join('|')})`,
    'g'
  )

  return text.split(pattern).map((part, index) => {
    if (!tokenSet.has(part)) return part
    return (
      <span
        key={index}
        className="rounded-[3px]"
        style={{
          backgroundColor: 'var(--accent-soft)',
          color: 'var(--accent-sky)'
        }}
      >
        {part}
      </span>
    )
  })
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
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)

  const allowedTokens = useMemo(
    () => prompt.placeholders.map((p) => p.token),
    [prompt.placeholders]
  )

  const syncScroll = () => {
    if (backdropRef.current && textareaRef.current) {
      backdropRef.current.scrollTop = textareaRef.current.scrollTop
      backdropRef.current.scrollLeft = textareaRef.current.scrollLeft
    }
  }

  // Sync draft when stored prompt changes (e.g. after save/reset/refresh)
  useEffect(() => {
    setDraft(activeText)
    if (!prompt.isCustomized) {
      setShowDefault(false)
      setConfirmReset(false)
    }
  }, [activeText, prompt.isCustomized])

  useEffect(() => {
    syncScroll()
  }, [draft])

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
        <div
          className="relative rounded-lg border overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-input)',
            borderColor: hasUnsavedChanges ? 'var(--accent-border)' : 'var(--border-subtle)'
          }}
        >
          <div
            ref={backdropRef}
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 overflow-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words"
            style={{ color: 'var(--text-primary)' }}
          >
            {renderHighlightedPrompt(draft, allowedTokens)}
            {draft.endsWith('\n') ? '\u200b' : null}
          </div>
          <textarea
            ref={textareaRef}
            id={`prompt-editor-${prompt.id}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onScroll={syncScroll}
            rows={10}
            spellCheck={false}
            className="relative z-10 block w-full p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words outline-none resize-y min-h-[160px] bg-transparent border-0"
            style={{
              backgroundColor: 'transparent',
              color: 'transparent',
              caretColor: 'var(--text-primary)'
            }}
          />
        </div>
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
            {renderHighlightedPrompt(prompt.defaultTemplate, allowedTokens)}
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
  const [selectedPromptId, setSelectedPromptId] = useState<InternalPromptId>(() =>
    resolveDefaultPromptId(activeStudio)
  )
  const [highlightedId, setHighlightedId] = useState<InternalPromptId | null>(null)

  const isMixedStudio = activeStudio === 'mixed'
  const availableTabs = isMixedStudio ? [MIXED_TAB] : MODALITY_TABS
  const selectedPrompt = internalPrompts.find((p) => p.id === selectedPromptId)

  useEffect(() => {
    if (!open) {
      setHighlightedId(null)
      return
    }

    const fallbackId = resolveDefaultPromptId(activeStudio)
    const pendingId = pendingFocusPromptId
    pendingFocusPromptId = null

    const allowedIds =
      activeStudio === 'mixed'
        ? [MIXED_TAB.id]
        : MODALITY_TABS.map((tab) => tab.id)

    if (pendingId && allowedIds.includes(pendingId)) {
      setSelectedPromptId(pendingId)
      setHighlightedId(pendingId)
    } else {
      setSelectedPromptId(fallbackId)
    }
  }, [open, activeStudio])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  useEffect(() => {
    if (!open || !highlightedId) return
    if (selectedPrompt?.id !== highlightedId) return

    const rafId = requestAnimationFrame(() => {
      document
        .getElementById(`internal-prompt-card-${highlightedId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
    const timer = window.setTimeout(() => {
      setHighlightedId((curr) => (curr === highlightedId ? null : curr))
    }, 2500)

    return () => {
      cancelAnimationFrame(rafId)
      window.clearTimeout(timer)
    }
  }, [open, highlightedId, selectedPrompt?.id])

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

        {/* Modality Selector Bar */}
        <div
          className="px-5 py-2.5 border-b shrink-0 flex items-center justify-between gap-3 flex-wrap"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <div
            role="tablist"
            aria-label="Prompt modalities"
            className="inline-flex items-center gap-1 p-1 rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)'
            }}
          >
            {availableTabs.map((tab) => {
              const Icon = tab.icon
              const isSelected = selectedPromptId === tab.id
              const promptInfo = internalPrompts.find((p) => p.id === tab.id)
              const isCustomized = Boolean(promptInfo?.isCustomized)

              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setSelectedPromptId(tab.id)
                    setHighlightedId(null)
                  }}
                  className="h-7 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                    color: isSelected ? 'var(--accent-sky)' : 'var(--text-secondary)',
                    border: isSelected
                      ? '1px solid var(--accent-border)'
                      : '1px solid transparent'
                  }}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {isCustomized && (
                    <span
                      title="Customized prompt"
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: 'var(--accent-sky)' }}
                    />
                  )}
                </button>
              )
            })}
          </div>

          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {isMixedStudio
              ? 'Dedicated prompt for Mixed Studio (Muse Spark).'
              : 'Each modality has its own prompt and saves independently.'}
          </span>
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
          ) : selectedPrompt ? (
            <InternalPromptCard
              key={selectedPrompt.id}
              prompt={selectedPrompt}
              isSaving={isSaving}
              isHighlighted={highlightedId === selectedPrompt.id}
              onSave={saveCustomInternalPrompt}
              onReset={resetInternalPrompt}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}
