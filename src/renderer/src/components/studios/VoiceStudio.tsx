import { useMemo, useState } from 'react'
import {
  AudioLines,
  Copy,
  FileAudio,
  Mic,
  MicOff,
  Plus,
  Radio,
  Save,
  ShieldAlert,
  Trash2,
  Upload
} from 'lucide-react'
import type { AssetRef, VoiceMode } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'
import { useAutoScrollToBottom } from '../../hooks/useAutoScrollToBottom'

const VOICE_TABS: Array<{ id: VoiceMode; label: string; desc: string }> = [
  {
    id: 'batch_transcribe',
    label: 'Batch Transcribe',
    desc: 'Upload WAV/Ogg Opus audio (≤10 min, 32 MB) via POST /v1/asr/transcribe'
  },
  {
    id: 'realtime_asr',
    label: 'Realtime ASR',
    desc: 'Streaming speech-to-text over WSS /v1/asr/realtime'
  },
  {
    id: 'realtime_voice',
    label: 'Realtime Voice',
    desc: 'Conversational speech-to-speech over WSS /v1/voice/realtime'
  }
]

export function VoiceStudio() {
  const activeProject = useAppStore((s) => s.activeProject)
  const voiceParams = useAppStore((s) => s.voiceParams)
  const attachedInputs = useAppStore((s) => s.attachedInputs)
  const runs = useAppStore((s) => s.runs)
  const assets = useAppStore((s) => s.assets)
  const realtimeState = useAppStore((s) => s.realtimeState)
  const realtimeTranscript = useAppStore((s) => s.realtimeTranscript)
  const monthly = useAppStore((s) => s.usageSummary.monthly)
  const feedLayout = useAppStore((s) => s.feedLayout)

  const updateVoiceParams = useAppStore((s) => s.updateVoiceParams)
  const importFilesDialog = useAppStore((s) => s.importFilesDialog)
  const startRealtime = useAppStore((s) => s.startRealtime)
  const stopRealtime = useAppStore((s) => s.stopRealtime)
  const sendRealtimeChunk = useAppStore((s) => s.sendRealtimeChunk)
  const clearRealtimeTranscript = useAppStore((s) => s.clearRealtimeTranscript)
  const attachInput = useAppStore((s) => s.attachInput)
  const promoteOutputToReference = useAppStore((s) => s.promoteOutputToReference)
  const pushToast = useAppStore((s) => s.pushToast)
  const setUsageDrawerOpen = useAppStore((s) => s.setUsageDrawerOpen)

  const [realtimeInputText, setRealtimeInputText] = useState('')

  const mode: VoiceMode = voiceParams.mode ?? 'batch_transcribe'
  const audioInputs = attachedInputs.filter((a) => a.modality === 'audio')

  const voiceRuns = useMemo(
    () =>
      runs
        .filter((r) => r.studioMode === 'voice')
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [runs]
  )

  const lastTranscriptLine = realtimeTranscript[realtimeTranscript.length - 1]

  const { containerRef, contentRef } = useAutoScrollToBottom({
    resetDeps: [activeProject?.id, mode, voiceRuns.length],
    stickDeps: [feedLayout]
  })

  const { containerRef: transcriptContainerRef, contentRef: transcriptContentRef } =
    useAutoScrollToBottom({
      resetDeps: [activeProject?.id, mode, realtimeTranscript.length],
      stickDeps: [lastTranscriptLine?.text, lastTranscriptLine?.isFinal]
    })

  const assetMap = useMemo(() => {
    const map = new Map<string, AssetRef>()
    for (const a of assets) map.set(a.id, a)
    return map
  }, [assets])

  const handleCopyTranscript = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      pushToast('success', 'Transcript copied to clipboard.')
    } catch {
      pushToast('error', 'Failed to copy transcript.')
    }
  }

  const handleSendRealtimeText = async () => {
    const text = realtimeInputText.trim()
    if (!text) return
    await sendRealtimeChunk({ type: 'text', text })
    setRealtimeInputText('')
  }

  const isSessionActive = realtimeState === 'connecting' || realtimeState === 'connected'
  const isBudgetBlocked = Boolean(monthly.limitExceeded)

  return (
    <div ref={containerRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
      {!activeProject ? (
        <div className="h-full flex flex-col items-center justify-center text-center gap-2">
          <AudioLines className="w-10 h-10" style={{ color: 'var(--status-warning)' }} />
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Voice & Audio Studio
          </h2>
          <p className="text-xs max-w-md" style={{ color: 'var(--text-muted)' }}>
            Open a project folder to run batch transcription, realtime streaming ASR, or realtime
            speech-to-speech sessions.
          </p>
        </div>
      ) : (
        <div ref={contentRef} className="max-w-4xl mx-auto space-y-5">
          {/* Mode Tabs */}
          <div
            className="grid grid-cols-3 gap-1.5 p-1 rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)'
            }}
          >
            {VOICE_TABS.map((tab) => {
              const active = mode === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => updateVoiceParams({ mode: tab.id })}
                  className="px-3 py-2 rounded-lg text-left transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    border: active ? '1px solid var(--accent-border)' : '1px solid transparent'
                  }}
                >
                  <div
                    className="text-xs font-semibold"
                    style={{ color: active ? 'var(--accent-sky)' : 'var(--text-primary)' }}
                  >
                    {tab.label}
                  </div>
                  <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                    {tab.desc}
                  </div>
                </button>
              )
            })}
          </div>

          {/* Batch Transcribe Mode */}
          {mode === 'batch_transcribe' && (
            <div className="space-y-4">
              <div
                className="rounded-xl border border-dashed p-5 flex items-center justify-between gap-4 flex-wrap"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)'
                }}
              >
                <div className="flex items-center gap-3">
                  <FileAudio className="w-6 h-6" style={{ color: 'var(--status-warning)' }} />
                  <div>
                    <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {audioInputs.length > 0
                        ? `${audioInputs.length} audio file(s) attached and ready`
                        : 'Attach an audio file to transcribe'}
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Supports WAV / Ogg Opus up to 10 min / 32 MB. Click Run in the composer below.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void importFilesDialog()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import Audio
                </button>
              </div>

              {/* Transcript History */}
              <div
                className={
                  voiceRuns.length === 0 || feedLayout === 'list'
                    ? 'space-y-3'
                    : feedLayout === 'mosaic'
                      ? 'columns-1 sm:columns-2 gap-4'
                      : 'grid grid-cols-1 sm:grid-cols-2 gap-4'
                }
              >
                {voiceRuns.length === 0 ? (
                  <p className="text-xs text-center py-8" style={{ color: 'var(--text-muted)' }}>
                    No transcription runs yet.
                  </p>
                ) : (
                  voiceRuns.map((run) => {
                    const outAsset = run.outputAssetIds
                      .map((id) => assetMap.get(id))
                      .find((a): a is AssetRef => Boolean(a))
                    const text = run.outputText ?? ''
                    return (
                      <div
                        key={run.id}
                        className={`rounded-xl border p-4 space-y-2.5 ${
                          feedLayout === 'mosaic' ? 'break-inside-avoid mb-4' : ''
                        }`}
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)'
                        }}
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {run.modelId}
                          </span>
                          <span className="font-mono tabular-nums" style={{ color: 'var(--status-success)' }}>
                            {run.costUsd !== undefined ? `$${run.costUsd.toFixed(4)}` : ''}
                          </span>
                        </div>
                        <pre
                          className="text-xs font-mono whitespace-pre-wrap leading-relaxed p-3 rounded-lg border max-h-64 overflow-y-auto"
                          style={{
                            backgroundColor: 'var(--bg-input)',
                            borderColor: !text && run.error?.message ? 'var(--status-error)' : 'var(--border-subtle)',
                            color: !text && run.error?.message ? 'var(--status-error)' : 'var(--text-primary)'
                          }}
                        >
                          {text || run.error?.message || '(Processing or empty transcript)'}
                        </pre>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {text && (
                            <button
                              type="button"
                              onClick={() => void handleCopyTranscript(text)}
                              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] border cursor-pointer"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)'
                              }}
                            >
                              <Copy className="w-3 h-3" />
                              Copy
                            </button>
                          )}
                          {outAsset && (
                            <>
                              <button
                                type="button"
                                onClick={() => attachInput(outAsset)}
                                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border cursor-pointer"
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
                                onClick={() => void promoteOutputToReference(outAsset.id)}
                                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] border cursor-pointer"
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
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          )}

          {/* Realtime ASR & Realtime Voice Modes */}
          {(mode === 'realtime_asr' || mode === 'realtime_voice') && (
            <div className="space-y-4">
              {isBudgetBlocked && (
                <div
                  className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: 'var(--status-error-soft)',
                    borderColor: 'var(--status-error)',
                    color: 'var(--text-primary)'
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldAlert
                      className="w-4 h-4 shrink-0"
                      style={{ color: 'var(--status-error)' }}
                    />
                    <span className="text-[11px] leading-snug">
                      <strong style={{ color: 'var(--status-error)' }}>
                        Blocked locally:
                      </strong>{' '}
                      Monthly budget limit reached. Realtime sessions are paused (not a
                      server-side API restriction).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUsageDrawerOpen(true)}
                    className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold text-white cursor-pointer hover:opacity-90"
                    style={{ backgroundColor: 'var(--status-error)' }}
                  >
                    Manage Limit
                  </button>
                </div>
              )}

              <div
                className="rounded-xl border p-4 flex items-center justify-between gap-3 flex-wrap"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: isSessionActive ? 'var(--accent-border)' : 'var(--border-subtle)'
                }}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center"
                    style={{
                      backgroundColor: isSessionActive
                        ? 'var(--status-streaming-soft)'
                        : 'var(--bg-elevated)'
                    }}
                  >
                    <Radio
                      className={`w-4 h-4 ${isSessionActive ? 'animate-pulse' : ''}`}
                      style={{
                        color: isSessionActive ? 'var(--status-streaming)' : 'var(--text-muted)'
                      }}
                    />
                  </div>
                  <div>
                    <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {mode === 'realtime_asr' ? 'Realtime ASR Session' : 'Realtime Voice Session'}
                    </div>
                    <div
                      className="text-[11px] capitalize"
                      style={{
                        color:
                          realtimeState === 'error'
                            ? 'var(--status-error)'
                            : 'var(--text-muted)'
                      }}
                    >
                      Status: {realtimeState}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {realtimeTranscript.length > 0 && (
                    <button
                      type="button"
                      onClick={clearRealtimeTranscript}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)'
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear
                    </button>
                  )}
                  {isSessionActive ? (
                    <button
                      type="button"
                      onClick={() => void stopRealtime()}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--status-error)' }}
                    >
                      <MicOff className="w-3.5 h-3.5" />
                      Stop Session
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBudgetBlocked}
                      title={
                        isBudgetBlocked
                          ? 'Blocked locally: monthly budget limit reached.'
                          : undefined
                      }
                      onClick={() => void startRealtime(mode)}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                    >
                      <Mic className="w-3.5 h-3.5" />
                      Start Session
                    </button>
                  )}
                </div>
              </div>

              {/* Optional text turn input when connected */}
              {isSessionActive && mode === 'realtime_voice' && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={realtimeInputText}
                    onChange={(e) => setRealtimeInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSendRealtimeText()
                    }}
                    placeholder="Send a text message into the realtime session..."
                    className="flex-1 text-xs px-3 py-2 rounded-lg border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleSendRealtimeText()}
                    className="px-3 py-2 rounded-lg text-xs font-medium text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  >
                    Send
                  </button>
                </div>
              )}

              {/* Live Transcript Stream */}
              <div
                ref={transcriptContainerRef}
                className="rounded-xl border p-4 min-h-[260px] max-h-[420px] overflow-y-auto"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)'
                }}
              >
                <div ref={transcriptContentRef} className="space-y-2">
                {realtimeTranscript.length === 0 ? (
                  <p className="text-xs text-center py-12" style={{ color: 'var(--text-muted)' }}>
                    Live transcript lines will stream here once the session connects.
                  </p>
                ) : (
                  realtimeTranscript.map((line) => (
                    <div key={line.id} className="text-xs leading-relaxed">
                      {line.speaker && (
                        <span
                          className="font-mono font-semibold mr-2"
                          style={{ color: 'var(--accent-sky)' }}
                        >
                          [{line.speaker}]
                        </span>
                      )}
                      <span
                        style={{
                          color: line.isFinal ? 'var(--text-primary)' : 'var(--text-muted)',
                          fontStyle: line.isFinal ? 'normal' : 'italic'
                        }}
                      >
                        {line.text}
                      </span>
                    </div>
                  ))
                )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
