import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Sparkles
} from 'lucide-react'
import type { AssetRef, RunRecord } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'
import { useAutoScrollToBottom } from '../../hooks/useAutoScrollToBottom'

function formatCost(usd?: number): string {
  if (!usd) return '$0.0000'
  return usd < 0.01 ? `$${usd.toFixed(5)}` : `$${usd.toFixed(4)}`
}

function ReasoningDrawer({
  text,
  isStreaming = false,
  defaultOpen = false
}: {
  text: string
  isStreaming?: boolean
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen || isStreaming)

  useEffect(() => {
    if (isStreaming) setOpen(true)
  }, [isStreaming])

  if (!text.trim()) return null

  return (
    <div
      className="rounded-lg border overflow-hidden mb-3"
      style={{
        backgroundColor: 'var(--bg-input)',
        borderColor: 'var(--border-subtle)'
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium cursor-pointer"
        style={{ color: 'var(--text-secondary)' }}
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5" />
        )}
        <Brain className="w-3.5 h-3.5" style={{ color: 'var(--accent-sky)' }} />
        <span>Reasoning</span>
        {isStreaming && (
          <Loader2 className="w-3 h-3 animate-spin ml-auto" style={{ color: 'var(--status-streaming)' }} />
        )}
      </button>
      {open && (
        <div
          className="px-3 pb-3 pt-1 text-xs font-mono whitespace-pre-wrap leading-relaxed border-t max-h-64 overflow-y-auto"
          style={{
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-muted)'
          }}
        >
          {text}
        </div>
      )}
    </div>
  )
}

interface ReasoningRunCardProps {
  run: RunRecord
  inputAssets: AssetRef[]
  primaryOutputAsset?: AssetRef
  isActiveStream: boolean
  feedLayout: 'list' | 'gallery' | 'mosaic'
  copied: boolean
  onCopy: (id: string, text: string) => void
  onAttachInput: (asset: AssetRef) => void
  onPromoteOutput: (assetId: string) => void
  onReusePrompt: (text: string, label?: string) => void
}

function ActiveReasoningBody({ run }: { run: RunRecord }) {
  const activeStreamText = useAppStore((s) => s.activeStreamText)
  const activeStreamReasoning = useAppStore((s) => s.activeStreamReasoning)
  const displayText = activeStreamText || run.outputText || ''
  const displayReasoning = activeStreamReasoning || run.reasoningText || ''

  return (
    <>
      <ReasoningDrawer
        text={displayReasoning}
        isStreaming={!displayText}
        defaultOpen={true}
      />
      {displayText ? (
        <div className="muse-markdown">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{displayText}</ReactMarkdown>
        </div>
      ) : (
        <div className="flex items-center gap-2 text-xs py-2" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Waiting for model output...
        </div>
      )}
    </>
  )
}

const ReasoningRunCard = memo(function ReasoningRunCard({
  run,
  inputAssets,
  primaryOutputAsset,
  isActiveStream,
  feedLayout,
  copied,
  onCopy,
  onAttachInput,
  onPromoteOutput,
  onReusePrompt
}: ReasoningRunCardProps) {
  const displayText = run.outputText || ''
  const displayReasoning = run.reasoningText || ''

  return (
    <div
      className={`space-y-3 ${feedLayout === 'mosaic' ? 'break-inside-avoid mb-4' : ''}`}
    >
      {/* User Prompt Bubble */}
      <div className="flex justify-end">
        <div
          className="max-w-[82%] rounded-2xl rounded-tr-sm px-4 py-2.5 border space-y-2"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)'
          }}
        >
          {inputAssets.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {inputAssets.map((asset) => (
                <span
                  key={asset.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border"
                  style={{
                    backgroundColor: 'var(--bg-hover)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)'
                  }}
                >
                  {asset.modality === 'image' && (
                    <img src={asset.url} alt="" className="w-3.5 h-3.5 rounded object-cover" />
                  )}
                  {asset.filename}
                </span>
              ))}
            </div>
          )}
          <p className="text-sm whitespace-pre-wrap" style={{ color: 'var(--text-primary)' }}>
            {run.prompt || '(No text prompt)'}
          </p>
        </div>
      </div>

      {/* Assistant Response Card */}
      <div
        className="rounded-xl border p-4 space-y-2"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: isActiveStream ? 'var(--accent-border)' : 'var(--border-subtle)'
        }}
      >
        {/* Meta Header */}
        <div className="flex items-center justify-between gap-2 pb-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-sky)' }} />
            <span className="text-xs font-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
              {run.modelId}
            </span>
            {isActiveStream && (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded-full flex items-center gap-1"
                style={{
                  backgroundColor: 'var(--status-streaming-soft)',
                  color: 'var(--status-streaming)'
                }}
              >
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                Streaming
              </span>
            )}
            {run.status === 'failed' && (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded-full"
                style={{
                  backgroundColor: 'var(--status-error-soft)',
                  color: 'var(--status-error)'
                }}
              >
                Failed
              </span>
            )}
          </div>
          <div
            className="flex items-center gap-2 text-[10px] font-mono tabular-nums"
            style={{ color: 'var(--text-muted)' }}
          >
            {run.usage?.outputTokens !== undefined && (
              <span>{run.usage.outputTokens.toLocaleString()} out</span>
            )}
            {run.costUsd !== undefined && (
              <span style={{ color: 'var(--status-success)' }}>{formatCost(run.costUsd)}</span>
            )}
          </div>
        </div>

        {isActiveStream ? (
          <ActiveReasoningBody run={run} />
        ) : (
          <>
            <ReasoningDrawer
              text={displayReasoning}
              isStreaming={false}
              defaultOpen={false}
            />
            {displayText ? (
              <div className="muse-markdown">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{displayText}</ReactMarkdown>
              </div>
            ) : run.error ? (
              <p className="text-xs" style={{ color: 'var(--status-error)' }}>
                {run.error.message}
              </p>
            ) : (
              <p className="text-xs italic" style={{ color: 'var(--text-muted)' }}>
                (Empty response)
              </p>
            )}
          </>
        )}

        {/* Output Action Bar */}
        {(displayText || primaryOutputAsset) && !isActiveStream && (
          <div
            className="flex items-center gap-1.5 pt-2.5 mt-2 border-t flex-wrap"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={() => onCopy(run.id, displayText)}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              {copied ? (
                <Check className="w-3 h-3" style={{ color: 'var(--status-success)' }} />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              {copied ? 'Copied' : 'Copy'}
            </button>

            {run.prompt.trim() && (
              <button
                type="button"
                onClick={() => onReusePrompt(run.prompt, 'original prompt')}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent-sky)'
                }}
              >
                <RotateCcw className="w-3 h-3" />
                Reuse Prompt
              </button>
            )}

            {primaryOutputAsset && (
              <>
                <button
                  type="button"
                  onClick={() => onAttachInput(primaryOutputAsset)}
                  className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    borderColor: 'var(--accent-border)',
                    color: 'var(--accent-sky)'
                  }}
                >
                  <Plus className="w-3 h-3" />
                  Use as Input
                </button>
                <button
                  type="button"
                  onClick={() => onPromoteOutput(primaryOutputAsset.id)}
                  className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border cursor-pointer transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)'
                  }}
                >
                  <Save className="w-3 h-3" />
                  Save to References
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
})

export function ReasoningStudio() {
  const activeProject = useAppStore((s) => s.activeProject)
  const runs = useAppStore((s) => s.runs)
  const assets = useAppStore((s) => s.assets)
  const activeRunId = useAppStore((s) => s.activeRunId)
  const isRunning = useAppStore((s) => s.isRunning)
  const feedLayout = useAppStore((s) => s.feedLayout)

  const attachInput = useAppStore((s) => s.attachInput)
  const promoteOutputToReference = useAppStore((s) => s.promoteOutputToReference)
  const pushToast = useAppStore((s) => s.pushToast)
  const reusePrompt = useAppStore((s) => s.reusePrompt)

  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const assetMap = useMemo(() => {
    const map = new Map<string, AssetRef>()
    for (const a of assets) map.set(a.id, a)
    return map
  }, [assets])

  const reasoningRuns = useMemo(
    () =>
      runs
        .filter((r) => r.studioMode === 'reasoning')
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [runs]
  )

  const { containerRef, contentRef } = useAutoScrollToBottom({
    resetDeps: [activeProject?.id, reasoningRuns.length, activeRunId],
    stickDeps: [isRunning, feedLayout]
  })

  const handleCopy = useCallback(
    (id: string, text: string) => {
      void (async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopiedId(id)
          pushToast('success', 'Copied response to clipboard.')
          if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
          copyTimerRef.current = setTimeout(() => {
            setCopiedId(null)
            copyTimerRef.current = null
          }, 1800)
        } catch {
          pushToast('error', 'Failed to copy text.')
        }
      })()
    },
    [pushToast]
  )

  const handlePromoteOutput = useCallback(
    (assetId: string) => {
      void promoteOutputToReference(assetId)
    },
    [promoteOutputToReference]
  )

  const renderRunTurn = (run: RunRecord) => {
    const isActiveStream = isRunning && run.id === activeRunId
    const inputAssets = run.inputAssetIds
      .map((id) => assetMap.get(id))
      .filter((a): a is AssetRef => Boolean(a))
    const primaryOutputAsset = run.outputAssetIds
      .map((id) => assetMap.get(id))
      .find((a): a is AssetRef => Boolean(a))

    return (
      <ReasoningRunCard
        key={run.id}
        run={run}
        inputAssets={inputAssets}
        primaryOutputAsset={primaryOutputAsset}
        isActiveStream={isActiveStream}
        feedLayout={feedLayout}
        copied={copiedId === run.id}
        onCopy={handleCopy}
        onAttachInput={attachInput}
        onPromoteOutput={handlePromoteOutput}
        onReusePrompt={reusePrompt}
      />
    )
  }

  return (
    <div ref={containerRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
      {!activeProject ? (
        <div className="h-full flex flex-col items-center justify-center text-center gap-2">
          <Sparkles className="w-10 h-10" style={{ color: 'var(--accent-sky)' }} />
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Reasoning & Multimodal Studio
          </h2>
          <p className="text-xs max-w-md" style={{ color: 'var(--text-muted)' }}>
            Open or create a project folder to run Muse Wonder, Spark, and Ember with streaming
            reasoning drawers and multimodal reference chaining.
          </p>
        </div>
      ) : reasoningRuns.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center text-center gap-2">
          <Brain className="w-10 h-10" style={{ color: 'var(--text-muted)' }} />
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Start a Reasoning Thread
          </h2>
          <p className="text-xs max-w-md" style={{ color: 'var(--text-muted)' }}>
            Attach images, PDFs, audio, video, or prior outputs from the sidebar and press{' '}
            <kbd className="px-1.5 py-0.5 rounded border text-[10px]" style={{ borderColor: 'var(--border-strong)' }}>
              Ctrl+Enter
            </kbd>{' '}
            to stream a response.
          </p>
        </div>
      ) : (
        <div
          ref={contentRef}
          className={
            feedLayout === 'list'
              ? 'max-w-4xl mx-auto flex flex-col gap-6'
              : feedLayout === 'mosaic'
                ? 'columns-1 lg:columns-2 gap-4'
                : 'grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch'
          }
        >
          {reasoningRuns.map(renderRunTurn)}
        </div>
      )}
    </div>
  )
}
