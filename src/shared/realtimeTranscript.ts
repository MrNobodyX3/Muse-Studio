export interface RealtimeTranscriptLine {
  id: string
  sessionId: string
  runId: string
  text: string
  speaker?: string
  isFinal: boolean
  timestamp: string
}

export interface RealtimeTranscriptDeltaInput {
  sessionId?: string
  runId: string
  text: string
  speaker?: string
  isFinal?: boolean
  timestamp: string
}

function defaultCreateId(): string {
  return `rt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function appendDeltaText(existing: string, incoming: string): string {
  if (!existing) return incoming
  if (!incoming) return existing
  if (/\s$/.test(existing) && /^\s/.test(incoming)) {
    return existing + incoming.replace(/^\s+/, '')
  }
  return existing + incoming
}

/**
 * Merges an incoming `realtime_transcript` event into the transcript list.
 * - Non-final deltas from the same speaker/session update the last in-progress
 *   entry in place instead of creating one line per word.
 * - Final transcripts replace the matching in-progress entry with the
 *   authoritative final text, or append if none is open.
 */
export function mergeRealtimeTranscript(
  transcript: RealtimeTranscriptLine[],
  input: RealtimeTranscriptDeltaInput,
  createId: () => string = defaultCreateId
): RealtimeTranscriptLine[] {
  const sessionId = input.sessionId ?? ''
  const isFinal = Boolean(input.isFinal)

  let matchIndex = -1
  for (let i = transcript.length - 1; i >= 0; i -= 1) {
    const entry = transcript[i]
    if (
      !entry.isFinal &&
      entry.speaker === input.speaker &&
      (!entry.sessionId || !sessionId || entry.sessionId === sessionId)
    ) {
      matchIndex = i
      break
    }
  }

  if (matchIndex !== -1) {
    const matched = transcript[matchIndex]
    const updated: RealtimeTranscriptLine = {
      ...matched,
      text: isFinal ? input.text : appendDeltaText(matched.text, input.text),
      isFinal,
      timestamp: input.timestamp
    }
    return [
      ...transcript.slice(0, matchIndex),
      updated,
      ...transcript.slice(matchIndex + 1)
    ]
  }

  return [
    ...transcript,
    {
      id: createId(),
      sessionId,
      runId: input.runId,
      text: input.text,
      speaker: input.speaker,
      isFinal,
      timestamp: input.timestamp
    }
  ]
}
