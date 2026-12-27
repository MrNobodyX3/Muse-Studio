import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  subscribeRealtimeAudio,
  subscribeRealtimeInterrupted,
  useAppStore
} from '../store/useAppStore'
import {
  DEFAULT_REALTIME_SAMPLE_RATE,
  RealtimeAudioController
} from '../utils/realtimeAudio'

export const VOICE_RATE_USD_PER_MIN = 0.02

export function formatVoiceDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

/**
 * Manages the Mixed Studio realtime voice session lifecycle:
 * - `RealtimeAudioController` capture & playback
 * - Barge-in (`realtime_interrupted`) playback clearing
 * - Elapsed duration timer & estimated cost
 * - Mic & speaker mute toggles
 * - Persisting final voice transcript turns into `activeMixedChat`
 */
export function useMixedRealtimeVoice() {
  const activeMixedChat = useAppStore((s) => s.activeMixedChat)
  const realtimeState = useAppStore((s) => s.realtimeState)
  const realtimeSessionId = useAppStore((s) => s.realtimeSessionId)
  const realtimeError = useAppStore((s) => s.realtimeError)
  const realtimeTranscript = useAppStore((s) => s.realtimeTranscript)

  const startRealtime = useAppStore((s) => s.startRealtime)
  const stopRealtime = useAppStore((s) => s.stopRealtime)
  const sendRealtimeChunk = useAppStore((s) => s.sendRealtimeChunk)
  const clearRealtimeTranscript = useAppStore((s) => s.clearRealtimeTranscript)
  const appendMixedVoiceTurn = useAppStore((s) => s.appendMixedVoiceTurn)
  const pushToast = useAppStore((s) => s.pushToast)

  const [micMuted, setMicMuted] = useState(false)
  const [speakerMuted, setSpeakerMuted] = useState(false)
  const [inputLevel, setInputLevel] = useState(0)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)

  const isMountedRef = useRef(true)
  const controllerRef = useRef<RealtimeAudioController | null>(null)
  const persistedLineIdsRef = useRef<Set<string>>(new Set())

  const sessionIdRef = useRef<string | null>(realtimeSessionId)
  sessionIdRef.current = realtimeSessionId

  const realtimeStateRef = useRef(realtimeState)
  realtimeStateRef.current = realtimeState

  const activeChatIdRef = useRef<string | null>(activeMixedChat?.id ?? null)
  activeChatIdRef.current = activeMixedChat?.id ?? null

  const stopRealtimeRef = useRef(stopRealtime)
  stopRealtimeRef.current = stopRealtime

  // Initialize audio controller and subscribe to incoming audio & barge-in events.
  useEffect(() => {
    isMountedRef.current = true
    const controller = new RealtimeAudioController({
      sampleRate: DEFAULT_REALTIME_SAMPLE_RATE,
      onAudioChunk: (audioBase64, mimeType) => {
        void useAppStore.getState().sendRealtimeChunk({
          type: 'audio_chunk',
          audioBase64,
          mimeType
        })
      },
      onInputLevel: (level) => {
        setInputLevel(level)
      },
      onError: (err) => {
        useAppStore.getState().pushToast('error', err.message)
      }
    })
    controllerRef.current = controller

    const unsubscribeAudio = subscribeRealtimeAudio((chunk) => {
      if (chunk.sessionId && sessionIdRef.current && chunk.sessionId !== sessionIdRef.current) {
        return
      }
      controller.enqueuePlayback(chunk.audioBase64, chunk.mimeType)
    })

    const unsubscribeInterrupted = subscribeRealtimeInterrupted((info) => {
      if (info.sessionId && sessionIdRef.current && info.sessionId !== sessionIdRef.current) {
        return
      }
      controller.clearPlayback()
    })

    return () => {
      isMountedRef.current = false
      unsubscribeAudio()
      unsubscribeInterrupted()
      void controller.stop()
      controllerRef.current = null
      if (
        sessionIdRef.current ||
        realtimeStateRef.current === 'connecting' ||
        realtimeStateRef.current === 'connected'
      ) {
        void stopRealtimeRef.current()
      }
    }
  }, [])

  // Start/stop mic capture alongside the realtime session state.
  useEffect(() => {
    const controller = controllerRef.current
    if (!controller || !isMountedRef.current) return

    if (realtimeState === 'connected') {
      if (!controller.isCapturing) {
        void controller.start().catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Microphone access failed.'
          pushToast('error', msg)
        })
      }
    } else if (
      realtimeState === 'idle' ||
      realtimeState === 'error' ||
      realtimeState === 'stopping'
    ) {
      void controller.stop()
      setInputLevel(0)
    }
  }, [realtimeState, pushToast])

  // Elapsed timer while connected.
  useEffect(() => {
    if (realtimeState !== 'connected') {
      if (realtimeState === 'idle') {
        setElapsedSeconds(0)
      }
      return
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [realtimeState])

  // Filter transcript lines for this session if sessionId is present.
  const visibleTranscript = useMemo(() => {
    if (!realtimeSessionId) return realtimeTranscript
    return realtimeTranscript.filter(
      (line) => !line.sessionId || line.sessionId === realtimeSessionId
    )
  }, [realtimeTranscript, realtimeSessionId])

  const inProgressTranscript = useMemo(
    () => visibleTranscript.filter((line) => !line.isFinal && line.text.trim().length > 0),
    [visibleTranscript]
  )

  // Reset persisted line IDs whenever the active chat or realtime session changes.
  useEffect(() => {
    persistedLineIdsRef.current.clear()
  }, [activeMixedChat?.id, realtimeSessionId])

  // Persist final user/assistant voice transcripts to the active Mixed chat.
  useEffect(() => {
    const chatId = activeChatIdRef.current
    if (!chatId) return

    for (const line of visibleTranscript) {
      if (!line.isFinal || !line.text.trim()) continue
      if (persistedLineIdsRef.current.has(line.id)) continue
      persistedLineIdsRef.current.add(line.id)

      const role = line.speaker?.toLowerCase() === 'user' ? 'user' : 'assistant'
      void Promise.resolve(
        appendMixedVoiceTurn({
          chatId,
          role,
          text: line.text,
          modelId: 'muse-realtime-voice-1.0'
        })
      ).catch((err: unknown) => {
        persistedLineIdsRef.current.delete(line.id)
        const msg = err instanceof Error ? err.message : 'Failed to save voice transcript.'
        pushToast('error', msg)
      })
    }
  }, [visibleTranscript, appendMixedVoiceTurn, pushToast])

  const startVoice = useCallback(async () => {
    setElapsedSeconds(0)
    setMicMuted(false)
    setSpeakerMuted(false)
    controllerRef.current?.setMuted(false)
    controllerRef.current?.setSpeakerMuted(false)
    clearRealtimeTranscript()
    persistedLineIdsRef.current.clear()

    const started = await startRealtime('realtime_voice', {
      mixedChatId: activeChatIdRef.current ?? undefined,
      sampleRate: DEFAULT_REALTIME_SAMPLE_RATE
    })
    if (!isMountedRef.current && started) {
      await controllerRef.current?.stop()
      await stopRealtimeRef.current()
    }
    return started
  }, [clearRealtimeTranscript, startRealtime])

  const stopVoice = useCallback(async () => {
    await controllerRef.current?.stop()
    await stopRealtime()
  }, [stopRealtime])

  const dismissVoiceError = useCallback(async () => {
    clearRealtimeTranscript()
    await controllerRef.current?.stop()
    await stopRealtime()
  }, [clearRealtimeTranscript, stopRealtime])

  const toggleMicMute = useCallback(() => {
    setMicMuted((prev) => {
      const next = !prev
      controllerRef.current?.setMuted(next)
      return next
    })
  }, [])

  const toggleSpeakerMute = useCallback(() => {
    setSpeakerMuted((prev) => {
      const next = !prev
      controllerRef.current?.setSpeakerMuted(next)
      return next
    })
  }, [])

  const sendVoiceText = useCallback(
    async (text: string) => {
      const trimmed = text.trim()
      if (!trimmed || realtimeStateRef.current !== 'connected') return
      await sendRealtimeChunk({ type: 'text', text: trimmed })
    },
    [sendRealtimeChunk]
  )

  const isSessionActive = realtimeState === 'connecting' || realtimeState === 'connected'
  const estimatedCostUsd = (elapsedSeconds / 60) * VOICE_RATE_USD_PER_MIN

  return {
    realtimeState,
    realtimeError,
    isSessionActive,
    micMuted,
    speakerMuted,
    inputLevel,
    elapsedSeconds,
    formattedDuration: formatVoiceDuration(elapsedSeconds),
    estimatedCostUsd,
    visibleTranscript,
    inProgressTranscript,
    startVoice,
    stopVoice,
    dismissVoiceError,
    toggleMicMute,
    toggleSpeakerMute,
    sendVoiceText
  }
}
