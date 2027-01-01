import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  AudioLines,
  FileAudio,
  FileCode,
  FileCode2,
  FileText,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Scan,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import type { AssetRef } from '@shared/types'
import { useAppStore } from '../../../store/useAppStore'
import { useAutoScrollToBottom } from '../../../hooks/useAutoScrollToBottom'
import { useMixedRealtimeVoice } from '../../../hooks/useMixedRealtimeVoice'
import { requestFocusInternalPrompt } from '../../settings/InternalPromptsModal'
import { VideoThumbnail } from '../../common/VideoThumbnail'
import { MixedMessageBubble } from './MixedMessageBubble'
import { RealtimeVoiceWarningModal } from './RealtimeVoiceWarningModal'

const STARTER_PROMPTS = [
  {
    title: 'Plan a 3-shot sci-fi storyboard',
    prompt: 'Help me plan a 3-shot sci-fi storyboard. Ask me about the style and mood first, then generate keyframes.'
  },
  {
    title: 'Generate hero image & extend into video',
    prompt: 'Generate a cinematic hero image of a lone astronaut overlooking a neon valley, then extend it into a 5-second video.'
  },
  {
    title: 'Brainstorm product launch visuals',
    prompt: 'I want to create launch visuals for a minimalist audio device. Ask me clarifying questions before generating assets.'
  }
]

function ChipIcon({ asset }: { asset: AssetRef }) {
  if (asset.modality === 'image') {
    return (
      <img
        src={asset.url}
        alt={asset.filename}
        className="w-5 h-5 rounded object-cover shrink-0"
      />
    )
  }
  if (asset.modality === 'video') {
    return (
      <VideoThumbnail
        src={asset.url}
        cacheKey={asset.sha256 || asset.url}
        alt={asset.filename}
        className="w-5 h-5 rounded object-cover shrink-0"
        iconClassName="w-3.5 h-3.5 shrink-0"
      />
    )
  }
  switch (asset.modality) {
    case 'audio':
      return <FileAudio className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-warning)' }} />
    case 'pdf':
      return <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-error)' }} />
    case 'mask':
      return <Scan className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-streaming)' }} />
    default:
      return <FileCode className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
  }
}

export function MixedStudio() {
  const activeProject = useAppStore((s) => s.activeProject)
  const assets = useAppStore((s) => s.assets)
  const activeMixedChat = useAppStore((s) => s.activeMixedChat)
  const activeMixedChatId = useAppStore((s) => s.activeMixedChatId)
  const mixedLoading = useAppStore((s) => s.mixedLoading)
  const mixedStreamingMessageId = useAppStore((s) => s.mixedStreamingMessageId)
  const attachedInputs = useAppStore((s) => s.attachedInputs)

  const attachInput = useAppStore((s) => s.attachInput)
  const detachInput = useAppStore((s) => s.detachInput)
  const clearAttachedInputs = useAppStore((s) => s.clearAttachedInputs)
  const setSelectedAssetId = useAppStore((s) => s.setSelectedAssetId)
  const sendMixedMessage = useAppStore((s) => s.sendMixedMessage)
  const cancelMixedTurn = useAppStore((s) => s.cancelMixedTurn)
  const setInternalPromptsModalOpen = useAppStore((s) => s.setInternalPromptsModalOpen)
  const hideMixedRealtimeVoiceWarning = useAppStore((s) => s.hideMixedRealtimeVoiceWarning)
  const setHideMixedRealtimeVoiceWarning = useAppStore((s) => s.setHideMixedRealtimeVoiceWarning)

  const {
    realtimeState,
    realtimeError,
    isSessionActive,
    micMuted,
    speakerMuted,
    inputLevel,
    formattedDuration,
    estimatedCostUsd,
    inProgressTranscript,
    startVoice,
    stopVoice,
    dismissVoiceError,
    toggleMicMute,
    toggleSpeakerMute
  } = useMixedRealtimeVoice()

  const [draft, setDraft] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [voiceWarningOpen, setVoiceWarningOpen] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    const handleMixedReusePrompt = (e: Event) => {
      const prompt = (e as CustomEvent<{ prompt?: string }>).detail?.prompt
      if (typeof prompt !== 'string') return
      setDraft(prompt)
      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(el.value.length, el.value.length)
      })
    }
    window.addEventListener('muse:mixed-reuse-prompt', handleMixedReusePrompt)
    return () => window.removeEventListener('muse:mixed-reuse-prompt', handleMixedReusePrompt)
  }, [])

  const messages = activeMixedChat?.messages ?? []
  const isStreaming = Boolean(mixedStreamingMessageId)
  const hasActiveGenerations = messages.some((m) =>
    (m.generations ?? []).some(
      (g) => g.status === 'queued' || g.status === 'running' || g.status === 'streaming'
    )
  )
  const isCancellable = isStreaming || hasActiveGenerations
  const lastMessage = messages[messages.length - 1]
  const lastInProgressVoice = inProgressTranscript[inProgressTranscript.length - 1]

  const attachedIdSet = useMemo(
    () => new Set(attachedInputs.map((a) => a.id)),
    [attachedInputs]
  )

  const { containerRef, contentRef } = useAutoScrollToBottom({
    resetDeps: [
      activeProject?.id,
      activeMixedChatId,
      messages.length,
      mixedStreamingMessageId,
      inProgressTranscript.length
    ],
    stickDeps: [
      lastMessage?.text,
      lastMessage?.reasoningText,
      lastMessage?.generations?.length,
      lastMessage?.questions?.length,
      lastInProgressVoice?.text
    ]
  })

  const handleSend = async (textOverride?: string) => {
    const text = (textOverride ?? draft).trim()
    if (!text || !activeProject || isStreaming) return
    const ids = textOverride ? [] : attachedInputs.map((a) => a.id)
    const sent = await sendMixedMessage(text, ids)
    if (sent && !textOverride) {
      setDraft('')
      clearAttachedInputs()
      setPickerOpen(false)
    }
  }

  const toggleAsset = (asset: AssetRef) => {
    if (attachedIdSet.has(asset.id)) {
      detachInput(asset.id)
    } else {
      attachInput(asset)
    }
  }

  const handleVoiceButtonClick = () => {
    if (isSessionActive) {
      void stopVoice()
      return
    }
    if (hideMixedRealtimeVoiceWarning) {
      void startVoice()
    } else {
      setVoiceWarningOpen(true)
    }
  }

  const handleConfirmVoiceWarning = (dontShowAgain: boolean) => {
    if (dontShowAgain) {
      void setHideMixedRealtimeVoiceWarning(true)
    }
    setVoiceWarningOpen(false)
    void startVoice()
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
      {/* Scrollable Chat Feed */}
      <div ref={containerRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
        {!activeProject ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2">
            <Sparkles className="w-10 h-10" style={{ color: 'var(--accent-sky)' }} />
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Mixed Spark Chat
            </h2>
            <p className="text-xs max-w-md" style={{ color: 'var(--text-muted)' }}>
              Open or create a project folder to collaborate with Spark in a unified feed with
              inline image/video/audio generation cards and interactive questions.
            </p>
          </div>
        ) : mixedLoading && !activeMixedChat ? (
          <div className="h-full flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading chat...
          </div>
        ) : messages.length === 0 && inProgressTranscript.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-5 max-w-2xl mx-auto">
            <div className="space-y-2">
              <div
                className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center"
                style={{
                  background:
                    'linear-gradient(135deg, var(--accent-primary) 0%, var(--accent-sky) 100%)'
                }}
              >
                <Sparkles className="w-5 h-5 text-white" />
              </div>
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                Start a Mixed Spark Session
              </h2>
              <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--text-muted)' }}>
                Chat with Spark to plan projects, answer interactive clarifying questions, and
                generate images, videos, and audio right inside the conversation.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full">
              {STARTER_PROMPTS.map((starter) => (
                <button
                  key={starter.title}
                  type="button"
                  onClick={() => void handleSend(starter.prompt)}
                  className="text-left rounded-xl border p-3 transition-colors cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)'
                  }}
                >
                  <p className="text-xs font-medium leading-snug" style={{ color: 'var(--text-primary)' }}>
                    {starter.title}
                  </p>
                  <p className="text-[11px] mt-1 line-clamp-2" style={{ color: 'var(--text-muted)' }}>
                    {starter.prompt}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div ref={contentRef} className="max-w-4xl mx-auto flex flex-col gap-5 pb-4">
            {messages.map((msg) => (
              <MixedMessageBubble
                key={msg.id}
                message={msg}
                isStreaming={msg.id === mixedStreamingMessageId}
              />
            ))}

            {inProgressTranscript.map((line) => {
              const isUser = line.speaker?.toLowerCase() === 'user'
              if (isUser) {
                return (
                  <div key={line.id} className="flex justify-end">
                    <div
                      className="max-w-[82%] rounded-2xl rounded-tr-sm px-4 py-2.5 border space-y-1"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--accent-border)',
                        opacity: 0.9
                      }}
                    >
                      <div className="flex items-center gap-1.5 text-[10px]" style={{ color: 'var(--accent-sky)' }}>
                        <Mic className="w-3 h-3 animate-pulse" />
                        <span>Voice · Live</span>
                      </div>
                      <p className="text-sm whitespace-pre-wrap" style={{ color: 'var(--text-primary)' }}>
                        {line.text}
                      </p>
                    </div>
                  </div>
                )
              }
              return (
                <div
                  key={line.id}
                  className="rounded-xl border p-4 space-y-1.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--accent-border)',
                    opacity: 0.92
                  }}
                >
                  <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--accent-sky)' }}>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Spark</span>
                    <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>
                      Live Voice
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--text-primary)' }}>
                    {line.text}
                  </p>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Dedicated Inline Composer */}
      {activeProject && (
        <div
          className="shrink-0 border-t px-4 py-3 relative"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <div className="max-w-4xl mx-auto space-y-2">
            {/* Attached Input Chips (References & Prior Outputs) */}
            {attachedInputs.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider mr-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Inputs ({attachedInputs.length})
                </span>
                {attachedInputs.map((asset) => (
                  <div
                    key={asset.id}
                    onClick={() => setSelectedAssetId(asset.id)}
                    className="flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-md border text-[11px] max-w-[240px] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor:
                        asset.kind === 'output' ? 'var(--accent-border)' : 'var(--border-subtle)',
                      color: 'var(--text-primary)'
                    }}
                    title={`${asset.kind}: ${asset.relativePath}`}
                  >
                    <ChipIcon asset={asset} />
                    <span className="truncate font-medium">{asset.filename}</span>
                    <span
                      className="text-[9px] uppercase px-1 rounded shrink-0"
                      style={{
                        backgroundColor:
                          asset.kind === 'output' ? 'var(--accent-soft)' : 'var(--bg-hover)',
                        color:
                          asset.kind === 'output' ? 'var(--accent-sky)' : 'var(--text-muted)'
                      }}
                    >
                      {asset.kind === 'output' ? 'out' : 'ref'}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        detachInput(asset.id)
                      }}
                      className="p-0.5 rounded hover:opacity-80 cursor-pointer shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                      title="Remove input"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {attachedInputs.length > 1 && (
                  <button
                    type="button"
                    onClick={clearAttachedInputs}
                    className="text-[10px] px-1.5 py-0.5 rounded cursor-pointer hover:underline"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Clear all
                  </button>
                )}
              </div>
            )}

            {/* Internal Prompt Shortcut */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <Sparkles className="w-3 h-3 shrink-0" style={{ color: 'var(--accent-sky)' }} />
                <span>Muse Spark</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  requestFocusInternalPrompt('mixed-spark')
                  setInternalPromptsModalOpen(true)
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors hover:opacity-90 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent-sky)'
                }}
                title="View or customize the Muse Spark internal prompt"
              >
                <FileCode2 className="w-3 h-3 shrink-0" />
                <span>View &amp; Edit Internal Prompt</span>
              </button>
            </div>

            {/* Asset Picker Popover */}
            {pickerOpen && (
              <div
                className="rounded-xl border p-2.5 max-h-48 overflow-y-auto shadow-lg space-y-1"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)'
                }}
              >
                <div className="flex items-center justify-between px-1 pb-1">
                  <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Attach project assets
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    className="p-0.5 rounded cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {assets.length === 0 ? (
                  <p className="text-xs px-1 py-2" style={{ color: 'var(--text-muted)' }}>
                    No assets in this project yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {assets.map((asset) => {
                      const selected = attachedIdSet.has(asset.id)
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => toggleAsset(asset)}
                          className="flex items-center gap-2 px-2 py-1.5 rounded-lg border text-left text-xs cursor-pointer"
                          style={{
                            backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                            borderColor: selected ? 'var(--accent-border)' : 'var(--border-subtle)',
                            color: 'var(--text-primary)'
                          }}
                        >
                          {asset.modality === 'image' ? (
                            <img
                              src={asset.url}
                              alt=""
                              className="w-5 h-5 rounded object-cover shrink-0"
                            />
                          ) : asset.modality === 'video' ? (
                            <VideoThumbnail
                              src={asset.url}
                              cacheKey={asset.sha256 || asset.url}
                              alt=""
                              className="w-5 h-5 rounded object-cover shrink-0"
                              iconClassName="w-4 h-4 shrink-0"
                            />
                          ) : (
                            <Paperclip className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                          )}
                          <span className="truncate flex-1">{asset.filename}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Compact Inline Realtime Voice Bar (shown while connecting, connected, or error) */}
            {realtimeState === 'error' && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--status-error-soft)',
                  borderColor: 'rgba(239, 68, 68, 0.35)',
                  color: 'var(--status-error)'
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {realtimeError || 'Realtime voice session error.'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleVoiceButtonClick}
                    className="px-2 py-1 rounded-md text-[11px] font-medium text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--status-error)' }}
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => void dismissVoiceError()}
                    className="p-1 rounded-md cursor-pointer hover:opacity-80"
                    title="Dismiss error"
                    aria-label="Dismiss voice error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {isSessionActive && (
              <div
                className="flex items-center justify-between gap-3 rounded-xl border px-3 py-1.5"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--accent-border)'
                }}
              >
                {/* Left: Status + Mic Level + Timer/Cost */}
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center gap-1.5 shrink-0">
                    {realtimeState === 'connecting' ? (
                      <Loader2
                        className="w-3.5 h-3.5 animate-spin"
                        style={{ color: 'var(--status-warning)' }}
                      />
                    ) : (
                      <span
                        className="w-2 h-2 rounded-full animate-pulse"
                        style={{ backgroundColor: 'var(--status-success)' }}
                      />
                    )}
                    <span
                      className="text-xs font-medium"
                      style={{
                        color:
                          realtimeState === 'connected'
                            ? 'var(--status-success)'
                            : 'var(--status-warning)'
                      }}
                    >
                      {realtimeState === 'connected' ? 'Live Voice' : 'Connecting...'}
                    </span>
                  </div>

                  {/* Mic input level bar */}
                  <div
                    className="w-20 h-1.5 rounded-full overflow-hidden shrink-0"
                    style={{ backgroundColor: 'var(--bg-input)' }}
                    title="Microphone input level"
                  >
                    <div
                      className="h-full transition-all duration-75 rounded-full"
                      style={{
                        width: `${Math.min(100, Math.round(inputLevel * 100))}%`,
                        backgroundColor: micMuted ? 'var(--text-muted)' : 'var(--accent-sky)'
                      }}
                    />
                  </div>

                  {/* Elapsed timer + Est. cost */}
                  <div
                    className="text-[11px] font-mono tabular-nums truncate"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span style={{ color: 'var(--text-primary)' }}>{formattedDuration}</span>
                    <span className="mx-1.5" style={{ color: 'var(--text-muted)' }}>·</span>
                    <span style={{ color: 'var(--accent-sky)' }}>
                      ${estimatedCostUsd.toFixed(4)}
                    </span>
                    <span className="ml-1 hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
                      ($0.02/min)
                    </span>
                  </div>
                </div>

                {/* Right: Mute / Speaker / Stop */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={toggleMicMute}
                    className="h-7 w-7 rounded-lg border flex items-center justify-center cursor-pointer transition-colors"
                    style={{
                      backgroundColor: micMuted ? 'var(--status-error-soft)' : 'var(--bg-input)',
                      borderColor: micMuted ? 'rgba(239, 68, 68, 0.35)' : 'var(--border-subtle)',
                      color: micMuted ? 'var(--status-error)' : 'var(--text-secondary)'
                    }}
                    title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                    aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                  >
                    {micMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={toggleSpeakerMute}
                    className="h-7 w-7 rounded-lg border flex items-center justify-center cursor-pointer transition-colors"
                    style={{
                      backgroundColor: speakerMuted ? 'var(--status-warning-soft)' : 'var(--bg-input)',
                      borderColor: speakerMuted
                        ? 'rgba(245, 158, 11, 0.35)'
                        : 'var(--border-subtle)',
                      color: speakerMuted ? 'var(--status-warning)' : 'var(--text-secondary)'
                    }}
                    title={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                    aria-label={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                  >
                    {speakerMuted ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void stopVoice()}
                    className="h-7 px-2.5 rounded-lg text-[11px] font-medium text-white flex items-center gap-1 cursor-pointer"
                    style={{ backgroundColor: 'var(--status-error)' }}
                    title="Stop realtime voice session"
                  >
                    <Square className="w-2.5 h-2.5 fill-current" />
                    Stop
                  </button>
                </div>
              </div>
            )}

            {/* Input Row */}
            <div
              className="flex items-end gap-2 rounded-xl border p-2"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-strong)'
              }}
            >
              <button
                type="button"
                title="Attach project asset"
                onClick={() => setPickerOpen((v) => !v)}
                className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    pickerOpen || attachedInputs.length > 0 ? 'var(--accent-soft)' : 'transparent',
                  color:
                    pickerOpen || attachedInputs.length > 0
                      ? 'var(--accent-sky)'
                      : 'var(--text-secondary)'
                }}
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void handleSend()
                  }
                }}
                placeholder="Ask Spark to plan, ask questions, or generate media... (Enter to send, Shift+Enter for newline)"
                className="flex-1 bg-transparent text-sm outline-none resize-none max-h-36 py-1 leading-relaxed"
                style={{ color: 'var(--text-primary)' }}
              />

              <button
                type="button"
                onClick={handleVoiceButtonClick}
                className="h-8 px-2.5 rounded-full border text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor: isSessionActive ? 'var(--status-error-soft)' : 'var(--bg-elevated)',
                  borderColor: isSessionActive ? 'rgba(239, 68, 68, 0.35)' : 'var(--border-subtle)',
                  color: isSessionActive ? 'var(--status-error)' : 'var(--text-primary)'
                }}
                title={isSessionActive ? 'Stop Realtime Voice' : 'Start Realtime Voice ($0.02/min)'}
                aria-label={isSessionActive ? 'Stop Realtime Voice' : 'Start Realtime Voice'}
              >
                {realtimeState === 'connecting' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isSessionActive ? (
                  <Square className="w-3 h-3 fill-current" />
                ) : (
                  <AudioLines className="w-3.5 h-3.5" style={{ color: 'var(--accent-sky)' }} />
                )}
                <span className="hidden sm:inline">
                  {isSessionActive ? 'Stop' : 'Voice'}
                </span>
              </button>

              {isCancellable ? (
                <button
                  type="button"
                  onClick={() => void cancelMixedTurn()}
                  className="h-8 px-3 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 shrink-0 cursor-pointer"
                  style={{ backgroundColor: 'var(--status-error)' }}
                >
                  <Square className="w-3 h-3 fill-current" />
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!draft.trim()}
                  onClick={() => void handleSend()}
                  className="h-8 px-3 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      <RealtimeVoiceWarningModal
        open={voiceWarningOpen}
        onConfirm={handleConfirmVoiceWarning}
        onCancel={() => setVoiceWarningOpen(false)}
      />
    </div>
  )
}
