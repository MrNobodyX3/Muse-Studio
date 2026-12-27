import { describe, expect, it } from 'vitest'
import {
  mergeRealtimeTranscript,
  type RealtimeTranscriptLine
} from '@shared/realtimeTranscript'

describe('mergeRealtimeTranscript', () => {
  const makeId = (() => {
    let i = 0
    return () => `rt-${++i}`
  })()

  it('appends non-final deltas from the same speaker in place without creating one line per word', () => {
    let lines: RealtimeTranscriptLine[] = []
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'assistant',
        text: 'Hello',
        isFinal: false,
        timestamp: '2026-12-27T00:00:01Z'
      },
      makeId
    )
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'assistant',
        text: ' world',
        isFinal: false,
        timestamp: '2026-12-27T00:00:02Z'
      },
      makeId
    )
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'assistant',
        text: '!',
        isFinal: false,
        timestamp: '2026-12-27T00:00:03Z'
      },
      makeId
    )

    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      speaker: 'assistant',
      text: 'Hello world!',
      isFinal: false,
      timestamp: '2026-12-27T00:00:03Z'
    })
  })

  it('avoids double spaces when existing text ends with whitespace and delta starts with whitespace', () => {
    let lines: RealtimeTranscriptLine[] = []
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'user',
        text: 'Hi ',
        isFinal: false,
        timestamp: '2026-12-27T00:00:01Z'
      },
      makeId
    )
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'user',
        text: ' there',
        isFinal: false,
        timestamp: '2026-12-27T00:00:02Z'
      },
      makeId
    )

    expect(lines).toHaveLength(1)
    expect(lines[0].text).toBe('Hi there')
  })

  it('replaces the in-progress entry with the authoritative final transcript', () => {
    let lines: RealtimeTranscriptLine[] = []
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'assistant',
        text: 'Hel',
        isFinal: false,
        timestamp: '2026-12-27T00:00:01Z'
      },
      makeId
    )
    const originalId = lines[0].id

    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'assistant',
        text: 'Hello there, how can I help?',
        isFinal: true,
        timestamp: '2026-12-27T00:00:04Z'
      },
      makeId
    )

    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      id: originalId,
      speaker: 'assistant',
      text: 'Hello there, how can I help?',
      isFinal: true,
      timestamp: '2026-12-27T00:00:04Z'
    })
  })

  it('starts a new entry when speaker changes or previous entry is already final', () => {
    let lines: RealtimeTranscriptLine[] = []
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'user',
        text: 'Hey Spark',
        isFinal: true,
        timestamp: '2026-12-27T00:00:01Z'
      },
      makeId
    )
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'user',
        text: 'Next turn',
        isFinal: false,
        timestamp: '2026-12-27T00:00:02Z'
      },
      makeId
    )
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'assistant',
        text: 'Hi!',
        isFinal: true,
        timestamp: '2026-12-27T00:00:03Z'
      },
      makeId
    )

    expect(lines).toHaveLength(3)
    expect(lines.map((l) => [l.speaker, l.text, l.isFinal])).toEqual([
      ['user', 'Hey Spark', true],
      ['user', 'Next turn', false],
      ['assistant', 'Hi!', true]
    ])
  })

  it('merges interleaved deltas and final transcripts with the matching open speaker entry', () => {
    let lines: RealtimeTranscriptLine[] = []
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'user',
        text: 'Hello',
        isFinal: false,
        timestamp: '2026-12-27T00:00:01Z'
      },
      makeId
    )
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'assistant',
        text: 'Sure',
        isFinal: false,
        timestamp: '2026-12-27T00:00:02Z'
      },
      makeId
    )
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'user',
        text: ' world',
        isFinal: false,
        timestamp: '2026-12-27T00:00:03Z'
      },
      makeId
    )
    lines = mergeRealtimeTranscript(
      lines,
      {
        sessionId: 's1',
        runId: 'r1',
        speaker: 'user',
        text: 'Hello world!',
        isFinal: true,
        timestamp: '2026-12-27T00:00:04Z'
      },
      makeId
    )

    expect(lines).toHaveLength(2)
    expect(lines.map((l) => [l.speaker, l.text, l.isFinal])).toEqual([
      ['user', 'Hello world!', true],
      ['assistant', 'Sure', false]
    ])
  })
})
