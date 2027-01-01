import { memo, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Sparkles
} from 'lucide-react'
import type { AssetRef, MixedChatMessage } from '@shared/types'
import { useAppStore } from '../../../store/useAppStore'
import { MixedMediaCard } from './MixedMediaCard'
import { VideoThumbnail } from '../../common/VideoThumbnail'
import { MixedQuestionCard } from './MixedQuestionCard'

interface MixedMessageBubbleProps {
  message: MixedChatMessage
  isStreaming: boolean
}

function formatCost(usd?: number): string {
  if (!usd) return '$0.0000'
  return usd < 0.01 ? `$${usd.toFixed(5)}` : `$${usd.toFixed(4)}`
}

function ReasoningDrawer({ text, isStreaming }: { text: string; isStreaming: boolean }) {
  const [open, setOpen] = useState(isStreaming)

  if (!text.trim()) return null

  return (
    <div
      className="rounded-lg border overflow-hidden mb-2.5"
      style={{
        backgroundColor: 'var(--bg-input)',
        borderColor: 'var(--border-subtle)'
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-medium cursor-pointer"
        style={{ color: 'var(--text-secondary)' }}
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <Brain className="w-3.5 h-3.5" style={{ color: 'var(--accent-sky)' }} />
        <span>Reasoning</span>
        {isStreaming && (
          <Loader2
            className="w-3 h-3 animate-spin ml-auto"
            style={{ color: 'var(--status-streaming)' }}
          />
        )}
      </button>
      {open && (
        <div
          className="px-3 pb-2.5 pt-1 text-xs font-mono whitespace-pre-wrap leading-relaxed border-t max-h-56 overflow-y-auto"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
        >
          {text}
        </div>
      )}
    </div>
  )
}

export const MixedMessageBubble = memo(function MixedMessageBubble({ message, isStreaming }: MixedMessageBubbleProps) {
  const assets = useAppStore((s) => s.assets)
  const answerMixedQuestions = useAppStore((s) => s.answerMixedQuestions)
  const pushToast = useAppStore((s) => s.pushToast)

  const [copied, setCopied] = useState(false)

  const attachments = useMemo(() => {
    if (!message.attachmentAssetIds?.length) return []
    const map = new Map<string, AssetRef>()
    for (const a of assets) map.set(a.id, a)
    return message.attachmentAssetIds
      .map((id) => map.get(id))
      .filter((a): a is AssetRef => Boolean(a))
  }, [assets, message.attachmentAssetIds])

  const handleCopy = async () => {
    if (!message.text) return
    try {
      await navigator.clipboard.writeText(message.text)
      setCopied(true)
      pushToast('success', 'Copied message to clipboard.')
      setTimeout(() => setCopied(false), 1800)
    } catch {
      pushToast('error', 'Failed to copy text.')
    }
  }

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div
          className="max-w-[82%] rounded-2xl rounded-tr-sm px-4 py-2.5 border space-y-2"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)'
          }}
        >
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((asset) => (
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
                  {asset.modality === 'video' && (
                    <VideoThumbnail
                      src={asset.url}
                      cacheKey={asset.sha256 || asset.url}
                      className="w-3.5 h-3.5 rounded object-cover shrink-0"
                      iconClassName="w-3 h-3 shrink-0"
                    />
                  )}
                  {asset.filename}
                </span>
              ))}
            </div>
          )}
          <p className="text-sm whitespace-pre-wrap" style={{ color: 'var(--text-primary)' }}>
            {message.text}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div
      className="rounded-xl border p-4 space-y-2"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: isStreaming ? 'var(--accent-border)' : 'var(--border-subtle)'
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-0.5">
        <div className="flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-sky)' }} />
          <span className="text-xs font-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
            {message.modelId ?? 'Spark'}
          </span>
          {isStreaming && (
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
          {message.status === 'failed' && (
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
          {message.usage?.outputTokens !== undefined && (
            <span>{message.usage.outputTokens.toLocaleString()} out</span>
          )}
          {message.costUsd !== undefined && message.costUsd > 0 && (
            <span style={{ color: 'var(--status-success)' }}>{formatCost(message.costUsd)}</span>
          )}
        </div>
      </div>

      {/* Reasoning Drawer */}
      {message.reasoningText && (
        <ReasoningDrawer text={message.reasoningText} isStreaming={isStreaming && !message.text} />
      )}

      {/* Markdown Text */}
      {message.text ? (
        <div className="muse-markdown">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.text}</ReactMarkdown>
        </div>
      ) : message.error ? (
        <p className="text-xs" style={{ color: 'var(--status-error)' }}>
          {message.error.message}
        </p>
      ) : isStreaming ? (
        <div className="flex items-center gap-2 text-xs py-1" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Thinking...
        </div>
      ) : null}

      {/* Inline Media Generation Cards */}
      {message.generations && message.generations.length > 0 && (
        <div className="space-y-2">
          {message.generations.map((gen) => (
            <MixedMediaCard key={gen.id} messageId={message.id} generation={gen} />
          ))}
        </div>
      )}

      {/* Inline Interactive Question Cards */}
      {message.questions && message.questions.length > 0 && (
        <MixedQuestionCard
          questions={message.questions}
          answered={message.questionsAnswered}
          recordedAnswers={message.questionAnswers}
          disabled={isStreaming}
          onSubmit={(answers) => void answerMixedQuestions(message.id, answers)}
        />
      )}

      {/* Footer Actions */}
      {message.text && !isStreaming && (
        <div
          className="flex items-center gap-1.5 pt-2 mt-2 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={() => void handleCopy()}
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
        </div>
      )}
    </div>
  )
})
