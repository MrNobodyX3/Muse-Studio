import {
  DEFAULT_CHUNK_DURATION_MS,
  DEFAULT_REALTIME_SAMPLE_RATE,
  float32ToPcm16Base64,
  formatPcmMimeType,
  parsePcmMimeSampleRate,
  pcm16Base64ToFloat32,
  resampleFloat32
} from '../../../shared/realtimePcm'

export {
  DEFAULT_CHUNK_DURATION_MS,
  DEFAULT_REALTIME_SAMPLE_RATE,
  float32ToPcm16Base64,
  formatPcmMimeType,
  parsePcmMimeSampleRate,
  pcm16Base64ToFloat32,
  resampleFloat32
}

export interface RealtimeAudioControllerOptions {
  /** Target PCM16 sample rate for outgoing microphone chunks (e.g. 16000 or 24000). Defaults to 24000. */
  sampleRate?: number
  /** Duration in milliseconds of each emitted outgoing audio chunk. Defaults to 100ms. */
  chunkDurationMs?: number
  /** Called with base64-encoded little-endian PCM16 audio and its MIME type (e.g. "audio/pcm;rate=24000"). */
  onAudioChunk?: (audioBase64: string, mimeType: string) => void
  /** Optional callback for normalized RMS mic input level [0, 1]. */
  onInputLevel?: (level: number) => void
  /** Optional callback when playback starts or becomes idle. */
  onPlaybackStateChange?: (playing: boolean) => void
  /** Optional error callback for async capture/playback failures. */
  onError?: (error: Error) => void
}

const WORKLET_PROCESSOR_NAME = 'muse-realtime-capture-processor'
const WORKLET_PROCESSOR_CODE = `
class MuseRealtimeCaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      const copy = new Float32Array(input[0]);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor('${WORKLET_PROCESSOR_NAME}', MuseRealtimeCaptureProcessor);
`

/**
 * Browser / Electron renderer controller for Web Audio microphone capture
 * (with AudioWorkletNode + ScriptProcessorNode fallback) and gapless PCM16 playback.
 */
export class RealtimeAudioController {
  private readonly targetSampleRate: number
  private readonly chunkDurationMs: number
  private readonly onAudioChunk?: (audioBase64: string, mimeType: string) => void
  private readonly onInputLevel?: (level: number) => void
  private readonly onPlaybackStateChange?: (playing: boolean) => void
  private readonly onError?: (error: Error) => void

  private audioContext: AudioContext | null = null
  private mediaStream: MediaStream | null = null
  private sourceNode: MediaStreamAudioSourceNode | null = null
  private captureNode: AudioWorkletNode | ScriptProcessorNode | null = null
  private silentSinkNode: GainNode | null = null
  private playbackGainNode: GainNode | null = null

  private activeSources = new Set<AudioBufferSourceNode>()
  private nextPlaybackTime = 0
  private isPlaying = false

  private micMuted = false
  private speakerMuted = false
  private capturing = false

  private pendingChunks: Float32Array[] = []
  private pendingSampleCount = 0

  constructor(options: RealtimeAudioControllerOptions = {}) {
    this.targetSampleRate = options.sampleRate ?? DEFAULT_REALTIME_SAMPLE_RATE
    this.chunkDurationMs = options.chunkDurationMs ?? DEFAULT_CHUNK_DURATION_MS
    this.onAudioChunk = options.onAudioChunk
    this.onInputLevel = options.onInputLevel
    this.onPlaybackStateChange = options.onPlaybackStateChange
    this.onError = options.onError
  }

  get isCapturing(): boolean {
    return this.capturing
  }

  get isMuted(): boolean {
    return this.micMuted
  }

  get isSpeakerMuted(): boolean {
    return this.speakerMuted
  }

  /**
   * Starts microphone capture and streams resampled PCM16 base64 chunks via `onAudioChunk`.
   */
  async start(): Promise<void> {
    if (this.capturing) {
      return
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone capture is not supported in this environment')
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    })

    try {
      const ctx = this.ensureAudioContext()
      if (ctx.state === 'suspended') {
        await ctx.resume()
      }

      for (const track of stream.getAudioTracks()) {
        track.enabled = !this.micMuted
      }

      const source = ctx.createMediaStreamSource(stream)
      const silentSink = ctx.createGain()
      silentSink.gain.value = 0

      const captureNode = await this.createCaptureNode(ctx)
      source.connect(captureNode)
      captureNode.connect(silentSink)
      silentSink.connect(ctx.destination)

      this.mediaStream = stream
      this.sourceNode = source
      this.captureNode = captureNode
      this.silentSinkNode = silentSink
      this.capturing = true
    } catch (err) {
      for (const track of stream.getTracks()) {
        track.stop()
      }
      const error = err instanceof Error ? err : new Error(String(err))
      this.onError?.(error)
      throw error
    }
  }

  /**
   * Mutes or unmutes the microphone without tearing down the media stream.
   */
  setMuted(muted: boolean): void {
    this.micMuted = muted
    if (this.mediaStream) {
      for (const track of this.mediaStream.getAudioTracks()) {
        track.enabled = !muted
      }
    }
    if (muted) {
      this.pendingChunks = []
      this.pendingSampleCount = 0
      this.onInputLevel?.(0)
    }
  }

  /**
   * Mutes or unmutes speaker playback without discarding scheduled audio.
   */
  setSpeakerMuted(muted: boolean): void {
    this.speakerMuted = muted
    if (this.playbackGainNode && this.audioContext) {
      this.playbackGainNode.gain.setValueAtTime(muted ? 0 : 1, this.audioContext.currentTime)
    }
  }

  /**
   * Decodes incoming base64 PCM16 audio and schedules gapless sequential playback.
   */
  enqueuePlayback(audioBase64: string, mimeType?: string): void {
    const samples = pcm16Base64ToFloat32(audioBase64)
    if (samples.length === 0) {
      return
    }

    const sampleRate = parsePcmMimeSampleRate(mimeType, this.targetSampleRate)
    const ctx = this.ensureAudioContext()
    if (ctx.state === 'suspended') {
      void ctx.resume().catch((err) => {
        this.onError?.(err instanceof Error ? err : new Error(String(err)))
      })
    }

    const gainNode = this.ensurePlaybackGainNode(ctx)
    const audioBuffer = ctx.createBuffer(1, samples.length, sampleRate)
    audioBuffer.getChannelData(0).set(samples)

    const source = ctx.createBufferSource()
    source.buffer = audioBuffer
    source.connect(gainNode)

    const now = ctx.currentTime
    const startTime = Math.max(now, this.nextPlaybackTime)
    this.nextPlaybackTime = startTime + audioBuffer.duration

    this.activeSources.add(source)
    if (!this.isPlaying) {
      this.isPlaying = true
      this.onPlaybackStateChange?.(true)
    }

    source.onended = () => {
      source.disconnect()
      this.activeSources.delete(source)
      if (this.activeSources.size === 0 && this.isPlaying) {
        this.isPlaying = false
        this.nextPlaybackTime = 0
        this.onPlaybackStateChange?.(false)
      }
    }

    source.start(startTime)
  }

  /**
   * Immediately stops and clears all queued and currently playing audio (e.g. for barge-in).
   */
  clearPlayback(): void {
    for (const source of this.activeSources) {
      source.onended = null
      try {
        source.stop()
      } catch {
        // Ignore if source has already stopped
      }
      source.disconnect()
    }
    this.activeSources.clear()
    this.nextPlaybackTime = 0
    if (this.isPlaying) {
      this.isPlaying = false
      this.onPlaybackStateChange?.(false)
    }
  }

  /**
   * Stops microphone capture, clears playback, disconnects all nodes, and closes the AudioContext.
   */
  async stop(): Promise<void> {
    this.capturing = false
    this.pendingChunks = []
    this.pendingSampleCount = 0
    this.onInputLevel?.(0)

    this.clearPlayback()

    if (this.captureNode) {
      if ('onaudioprocess' in this.captureNode) {
        this.captureNode.onaudioprocess = null
      }
      if ('port' in this.captureNode) {
        this.captureNode.port.onmessage = null
      }
      this.captureNode.disconnect()
      this.captureNode = null
    }

    if (this.sourceNode) {
      this.sourceNode.disconnect()
      this.sourceNode = null
    }

    if (this.silentSinkNode) {
      this.silentSinkNode.disconnect()
      this.silentSinkNode = null
    }

    if (this.playbackGainNode) {
      this.playbackGainNode.disconnect()
      this.playbackGainNode = null
    }

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop()
      }
      this.mediaStream = null
    }

    if (this.audioContext) {
      const ctx = this.audioContext
      this.audioContext = null
      if (ctx.state !== 'closed') {
        await ctx.close()
      }
    }
  }

  private ensureAudioContext(): AudioContext {
    if (this.audioContext && this.audioContext.state !== 'closed') {
      return this.audioContext
    }
    const AudioCtx =
      typeof AudioContext !== 'undefined'
        ? AudioContext
        : (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) {
      throw new Error('Web Audio AudioContext is not supported in this environment')
    }
    this.audioContext = new AudioCtx({ latencyHint: 'interactive' })
    return this.audioContext
  }

  private ensurePlaybackGainNode(ctx: AudioContext): GainNode {
    if (!this.playbackGainNode) {
      this.playbackGainNode = ctx.createGain()
      this.playbackGainNode.gain.value = this.speakerMuted ? 0 : 1
      this.playbackGainNode.connect(ctx.destination)
    }
    return this.playbackGainNode
  }

  private async createCaptureNode(ctx: AudioContext): Promise<AudioWorkletNode | ScriptProcessorNode> {
    if (typeof AudioWorkletNode !== 'undefined' && ctx.audioWorklet && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      let blobUrl: string | null = null
      try {
        const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' })
        blobUrl = URL.createObjectURL(blob)
        await ctx.audioWorklet.addModule(blobUrl)
        const workletNode = new AudioWorkletNode(ctx, WORKLET_PROCESSOR_NAME, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 1
        })
        workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
          if (event.data instanceof Float32Array) {
            this.handleCapturedSamples(event.data, ctx.sampleRate)
          }
        }
        return workletNode
      } catch {
        // Fall back to ScriptProcessorNode if AudioWorklet fails (e.g. CSP or Electron environment)
      } finally {
        if (blobUrl) {
          URL.revokeObjectURL(blobUrl)
        }
      }
    }

    const scriptNode = ctx.createScriptProcessor(2048, 1, 1)
    scriptNode.onaudioprocess = (event: AudioProcessingEvent) => {
      const channel = event.inputBuffer.getChannelData(0)
      if (channel.length > 0) {
        this.handleCapturedSamples(new Float32Array(channel), ctx.sampleRate)
      }
    }
    return scriptNode
  }

  private handleCapturedSamples(samples: Float32Array, inputSampleRate: number): void {
    if (!this.capturing || this.micMuted) {
      return
    }

    if (this.onInputLevel) {
      let sumSq = 0
      for (let i = 0; i < samples.length; i++) {
        sumSq += samples[i] * samples[i]
      }
      const rms = Math.sqrt(sumSq / samples.length)
      this.onInputLevel(Math.min(1, rms))
    }

    const resampled = resampleFloat32(samples, inputSampleRate, this.targetSampleRate)
    if (resampled.length === 0) {
      return
    }

    this.pendingChunks.push(resampled)
    this.pendingSampleCount += resampled.length

    const targetChunkSamples = Math.max(1, Math.round((this.targetSampleRate * this.chunkDurationMs) / 1000))
    while (this.pendingSampleCount >= targetChunkSamples) {
      const merged = this.drainPendingSamples(targetChunkSamples)
      const base64 = float32ToPcm16Base64(merged)
      if (base64) {
        this.onAudioChunk?.(base64, formatPcmMimeType(this.targetSampleRate))
      }
    }
  }

  private drainPendingSamples(count: number): Float32Array {
    const out = new Float32Array(count)
    let offset = 0

    while (offset < count && this.pendingChunks.length > 0) {
      const head = this.pendingChunks[0]
      const needed = count - offset
      if (head.length <= needed) {
        out.set(head, offset)
        offset += head.length
        this.pendingChunks.shift()
      } else {
        out.set(head.subarray(0, needed), offset)
        this.pendingChunks[0] = head.subarray(needed)
        offset += needed
      }
    }

    this.pendingSampleCount -= offset
    return out
  }
}
