import { useEffect, useRef, useState } from 'react'
import { Check, Copy, RotateCcw, Sparkles } from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'

interface PromptRecoveryBlockProps {
  originalPrompt?: string
  enhancedPrompt?: string
  enhancerModelId?: string
  compact?: boolean
  onReuse?: (text: string, label?: string) => void
}

export function PromptRecoveryBlock({
  originalPrompt,
  enhancedPrompt,
  enhancerModelId,
  compact = false,
  onReuse
}: PromptRecoveryBlockProps) {
  const storeReusePrompt = useAppStore((s) => s.reusePrompt)
  const pushToast = useAppStore((s) => s.pushToast)
  const [copiedKey, setCopiedKey] = useState<'original' | 'enhanced' | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  const trimmedOriginal = originalPrompt?.trim() ?? ''
  const trimmedEnhanced = enhancedPrompt?.trim() ?? ''

  if (!trimmedOriginal && !trimmedEnhanced) return null

  const handleReuse = (text: string, label: string) => {
    if (onReuse) {
      onReuse(text, label)
    } else {
      storeReusePrompt(text, label)
    }
  }

  const handleCopy = async (key: 'original' | 'enhanced', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        setCopiedKey(null)
        timerRef.current = null
      }, 1500)
    } catch {
      pushToast('error', 'Failed to copy prompt.')
    }
  }

  const textClass = compact ? 'text-[11px] leading-relaxed' : 'text-xs leading-relaxed'

  return (
    <div className="space-y-2">
      {trimmedOriginal && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span
              className="text-[10px] font-medium uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              {trimmedEnhanced ? 'Original Prompt' : 'Prompt'}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopy('original', trimmedOriginal)}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }}
                title="Copy prompt"
              >
                {copiedKey === 'original' ? (
                  <Check className="w-2.5 h-2.5" style={{ color: 'var(--status-success)' }} />
                ) : (
                  <Copy className="w-2.5 h-2.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleReuse(trimmedOriginal, 'original prompt')}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent-sky)'
                }}
                title="Load original prompt into composer"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                Reuse Prompt
              </button>
            </div>
          </div>
          <p
            className={`${textClass} whitespace-pre-wrap break-words max-h-28 overflow-y-auto rounded p-2 border`}
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)'
            }}
          >
            {trimmedOriginal}
          </p>
        </div>
      )}

      {trimmedEnhanced && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-3 h-3 shrink-0" style={{ color: 'var(--accent-sky)' }} />
              <span
                className="text-[10px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--accent-sky)' }}
              >
                Enhanced Prompt
              </span>
              {enhancerModelId && (
                <span
                  className="text-[9px] font-mono px-1 py-0.5 rounded truncate max-w-[140px]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--text-muted)'
                  }}
                  title={enhancerModelId}
                >
                  {enhancerModelId}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopy('enhanced', trimmedEnhanced)}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }}
                title="Copy enhanced prompt"
              >
                {copiedKey === 'enhanced' ? (
                  <Check className="w-2.5 h-2.5" style={{ color: 'var(--status-success)' }} />
                ) : (
                  <Copy className="w-2.5 h-2.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleReuse(trimmedEnhanced, 'enhanced prompt')}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
                }}
                title="Load enhanced prompt into composer"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                Reuse Enhanced
              </button>
            </div>
          </div>
          <p
            className={`${textClass} whitespace-pre-wrap break-words max-h-28 overflow-y-auto rounded p-2 border`}
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--accent-border)',
              color: 'var(--text-primary)'
            }}
          >
            {trimmedEnhanced}
          </p>
        </div>
      )}
    </div>
  )
}
