import { useState } from 'react'
import { Check, CheckCircle2, HelpCircle, Send } from 'lucide-react'
import type { MixedInteractiveQuestion } from '@shared/types'

interface MixedQuestionCardProps {
  questions: MixedInteractiveQuestion[]
  answered?: boolean
  recordedAnswers?: Record<string, string | string[]>
  disabled?: boolean
  onSubmit: (answers: Record<string, string | string[]>) => void
}

export function MixedQuestionCard({
  questions,
  answered = false,
  recordedAnswers,
  disabled = false,
  onSubmit
}: MixedQuestionCardProps) {
  const [selections, setSelections] = useState<Record<string, string[]>>({})
  const [customTexts, setCustomTexts] = useState<Record<string, string>>({})

  if (questions.length === 0) return null

  const toggleSingle = (qId: string, optionId: string) => {
    if (answered || disabled) return
    setSelections((prev) => ({ ...prev, [qId]: [optionId] }))
  }

  const toggleMulti = (qId: string, optionId: string) => {
    if (answered || disabled) return
    setSelections((prev) => {
      const current = prev[qId] ?? []
      const exists = current.includes(optionId)
      return {
        ...prev,
        [qId]: exists ? current.filter((id) => id !== optionId) : [...current, optionId]
      }
    })
  }

  const handleSubmit = () => {
    if (answered || disabled) return
    const result: Record<string, string | string[]> = {}
    for (const q of questions) {
      const custom = (customTexts[q.id] ?? '').trim()
      const selected = selections[q.id] ?? []
      if (q.kind === 'free_text') {
        if (custom) result[q.id] = custom
      } else if (q.kind === 'multi_select') {
        const merged = custom ? [...selected, custom] : selected
        if (merged.length > 0) result[q.id] = merged
      } else {
        if (custom && selected.length === 0) result[q.id] = custom
        else if (selected.length > 0) result[q.id] = custom ? `${selected[0]} — ${custom}` : selected[0]
      }
    }
    if (Object.keys(result).length === 0) return
    onSubmit(result)
  }

  const hasAnyAnswer = questions.some((q) => {
    const custom = (customTexts[q.id] ?? '').trim()
    const selected = selections[q.id] ?? []
    return custom.length > 0 || selected.length > 0
  })

  const formatRecorded = (q: MixedInteractiveQuestion, val?: string | string[]): string => {
    if (!val) return '—'
    const mapLabel = (id: string) => q.options?.find((o) => o.id === id)?.label ?? id
    if (Array.isArray(val)) return val.map(mapLabel).join(', ')
    return mapLabel(val)
  }

  if (answered) {
    return (
      <div
        className="rounded-xl border p-3 mt-3 space-y-1.5"
        style={{
          backgroundColor: 'var(--bg-input)',
          borderColor: 'var(--border-subtle)'
        }}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--status-success)' }}>
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Answered</span>
        </div>
        {questions.map((q) => (
          <div key={q.id} className="text-xs flex flex-wrap gap-1.5">
            <span style={{ color: 'var(--text-muted)' }}>{q.prompt}</span>
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              {formatRecorded(q, recordedAnswers?.[q.id])}
            </span>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div
      className="rounded-xl border p-3.5 mt-3 space-y-3.5"
      style={{
        backgroundColor: 'var(--bg-input)',
        borderColor: 'var(--accent-border)'
      }}
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--accent-sky)' }}>
        <HelpCircle className="w-3.5 h-3.5" />
        <span>Spark needs your input</span>
      </div>

      {questions.map((q) => {
        const selected = selections[q.id] ?? []
        const showCustom = q.kind === 'free_text' || q.allowCustomReply !== false

        return (
          <div key={q.id} className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                {q.prompt}
              </p>
              {q.kind === 'multi_select' && (
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  Multi-select
                </span>
              )}
            </div>

            {q.options && q.options.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {q.options.map((opt) => {
                  const isSelected = selected.includes(opt.id)
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        q.kind === 'multi_select'
                          ? toggleMulti(q.id, opt.id)
                          : toggleSingle(q.id, opt.id)
                      }
                      className="text-left rounded-lg border px-2.5 py-2 transition-all cursor-pointer flex items-start gap-2 disabled:opacity-50"
                      style={{
                        backgroundColor: isSelected ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        borderColor: isSelected ? 'var(--accent-primary)' : 'var(--border-subtle)'
                      }}
                    >
                      <span
                        className="w-4 h-4 rounded shrink-0 mt-0.5 flex items-center justify-center border"
                        style={{
                          borderRadius: q.kind === 'multi_select' ? '4px' : '9999px',
                          backgroundColor: isSelected ? 'var(--accent-primary)' : 'transparent',
                          borderColor: isSelected ? 'var(--accent-primary)' : 'var(--border-strong)',
                          color: '#FFFFFF'
                        }}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className="block text-xs font-medium leading-snug"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {opt.label}
                        </span>
                        {opt.description && (
                          <span
                            className="block text-[11px] leading-snug mt-0.5"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {opt.description}
                          </span>
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}

            {showCustom && (
              <input
                type="text"
                disabled={disabled}
                value={customTexts[q.id] ?? ''}
                onChange={(e) =>
                  setCustomTexts((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
                placeholder={q.placeholder ?? 'Or type your own reply...'}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    handleSubmit()
                  }
                }}
                className="w-full h-8 px-2.5 rounded-lg border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
                }}
              />
            )}
          </div>
        )
      })}

      <div className="flex justify-end pt-1">
        <button
          type="button"
          disabled={!hasAnyAnswer || disabled}
          onClick={handleSubmit}
          className="h-7 px-3 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          style={{ backgroundColor: 'var(--accent-primary)' }}
        >
          <Send className="w-3 h-3" />
          Submit Answer
        </button>
      </div>
    </div>
  )
}
