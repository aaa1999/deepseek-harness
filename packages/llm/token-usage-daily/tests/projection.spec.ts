/** Pure-fold behavior of the `tokenUsageDaily` projection unit. */
import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createMessage, type TokenUsage } from '@deepseek-ai/dsh-llm'
import type { RetryId } from '@deepseek-ai/dsh-llm-retry/types'
import { SESSION_FORMAT_VERSION, SessionLogOffset, SessionSeq, type SessionEvent, type SessionHeader, type SessionId } from '@deepseek-ai/dsh-session'
import { foldTokenUsageDaily, tokenUsageDailyProjectionDefinition } from '../src/projection.ts'
import type { TokenUsageDailyState } from '../src/projection.ts'

const HOUR_MS = 3_600_000

const USAGE_A: TokenUsage = { inputTokens: 100, outputTokens: 40, cacheReadTokens: 7, cacheWriteTokens: 3 }
const USAGE_B: TokenUsage = { inputTokens: 200, outputTokens: 60 }

const assistantMessage = () => createMessage({ role: 'assistant', content: [], source: { kind: 'model', provider: 'mock', model: 'mock' } })

let nextSeq = 0

/** One raw-chunk stream record. */
function chunk(time: number, type: 'usage' | 'finish'): { type: 'chunk'; time: number; chunk: { type: 'usage'; usage: TokenUsage } | { type: 'finish'; reason: { kind: 'stop' } } } {
  return {
    type: 'chunk',
    time,
    chunk: type === 'usage' ? { type: 'usage', usage: USAGE_A } : { type: 'finish', reason: { kind: 'stop' } },
  }
}

/** An `assistant/attempt` settlement whose stream ends with the given chunks. */
function attempt(time: number, turn: number, step: number, ...chunks: ReturnType<typeof chunk>[]): SessionEvent {
  return { type: 'assistant/attempt', seq: SessionSeq(nextSeq++), time, data: { turn, step, stream: chunks } }
}

/** An `assistant/message` settlement carrying `usage`. */
function message(time: number, turn: number, step: number, usage: TokenUsage): SessionEvent {
  return {
    type: 'assistant/message',
    seq: SessionSeq(nextSeq++),
    time,
    surfaceOp: 'append',
    data: { turn, step, message: assistantMessage(), stream: [chunk(time, 'usage')], usage },
  }
}

/** One `llm/retry-started` record for a step. */
function retryStarted(turn: number, step: number): SessionEvent {
  return {
    type: 'llm/retry-started',
    seq: SessionSeq(nextSeq++),
    time: 0,
    data: { retryId: brandString<RetryId>('retry-1'), turn, step, retry: 1 },
  }
}

const header: SessionHeader = {
  version: SESSION_FORMAT_VERSION,
  id: brandString<SessionId>('spec-session'),
  createdAt: 0,
  cwd: '/tmp',
  isSeeded: false,
}

const bucketsOf = (state: TokenUsageDailyState, hour: number) => state.hours[String(hour)]
const sumOf = (state: TokenUsageDailyState) => Object.values(state.hours).reduce((total, buckets) => ({
  uncachedInputTokens: total.uncachedInputTokens + buckets.uncachedInputTokens,
  outputTokens: total.outputTokens + buckets.outputTokens,
  cacheReadTokens: total.cacheReadTokens + buckets.cacheReadTokens,
  cacheWriteTokens: total.cacheWriteTokens + buckets.cacheWriteTokens,
}), { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })

describe('tokenUsageDaily projection', () => {
  it('buckets one settlement into its event hour and names hours by decimal string', () => {
    const time = 5 * HOUR_MS + 1_000
    const state = foldTokenUsageDaily(header, SessionLogOffset(0), [message(time, 1, 1, USAGE_A)])
    expect(Object.keys(state.hours)).toEqual([String(5)])
    expect(bucketsOf(state, 5)).toEqual({ uncachedInputTokens: 100, outputTokens: 40, cacheReadTokens: 7, cacheWriteTokens: 3 })
  })

  it('adds a second step instead of replacing it', () => {
    const state = foldTokenUsageDaily(header, SessionLogOffset(0), [
      message(HOUR_MS, 1, 1, USAGE_A),
      attempt(2 * HOUR_MS, 1, 2, chunk(2 * HOUR_MS, 'usage')),
    ])
    expect(sumOf(state)).toEqual({ uncachedInputTokens: 200, outputTokens: 80, cacheReadTokens: 14, cacheWriteTokens: 6 })
  })

  it('replaces the slot a same-step settlement supersedes, across an hour boundary', () => {
    const state = foldTokenUsageDaily(header, SessionLogOffset(0), [
      attempt(HOUR_MS, 1, 1, chunk(HOUR_MS, 'usage')),
      message(3 * HOUR_MS, 1, 1, USAGE_B),
    ])
    expect(Object.keys(state.hours)).toEqual([String(3)])
    expect(bucketsOf(state, 3)).toEqual({ uncachedInputTokens: 200, outputTokens: 60, cacheReadTokens: 0, cacheWriteTokens: 0 })
  })

  it('keeps an identical same-step settlement and only closes the slot when a finish chunk ends it', () => {
    const first = foldTokenUsageDaily(header, SessionLogOffset(0), [attempt(HOUR_MS, 1, 1, chunk(HOUR_MS, 'usage'))])
    const second = tokenUsageDailyProjectionDefinition.apply(first, attempt(HOUR_MS, 1, 1, chunk(HOUR_MS, 'usage')))
    expect(second).toBe(first)
    const finished = tokenUsageDailyProjectionDefinition.apply(second, attempt(HOUR_MS, 1, 1, chunk(HOUR_MS, 'usage'), chunk(HOUR_MS, 'finish')))
    expect(finished).not.toBe(second)
    expect(finished.last).toBeNull()
    expect(sumOf(finished)).toEqual(sumOf(first))
  })

  it('closes the slot on llm/retry-started so the retried attempt adds instead of replacing', () => {
    const state = foldTokenUsageDaily(header, SessionLogOffset(0), [
      attempt(HOUR_MS, 1, 1, chunk(HOUR_MS, 'usage')),
      retryStarted(1, 1),
      attempt(2 * HOUR_MS, 1, 1, chunk(2 * HOUR_MS, 'usage')),
    ])
    expect(sumOf(state)).toEqual({ uncachedInputTokens: 200, outputTokens: 80, cacheReadTokens: 14, cacheWriteTokens: 6 })
    const closed = tokenUsageDailyProjectionDefinition.apply(
      foldTokenUsageDaily(header, SessionLogOffset(0), [attempt(HOUR_MS, 1, 1, chunk(HOUR_MS, 'usage'))]),
      retryStarted(1, 1),
    )
    expect(closed.last).toBeNull()
  })

  it('ignores a retry record for another step and returns the same reference for unrelated events', () => {
    const seeded = foldTokenUsageDaily(header, SessionLogOffset(0), [attempt(HOUR_MS, 1, 1, chunk(HOUR_MS, 'usage'))])
    expect(tokenUsageDailyProjectionDefinition.apply(seeded, retryStarted(2, 1))).toBe(seeded)
    expect(tokenUsageDailyProjectionDefinition.apply(seeded, { type: 'turn/start', seq: SessionSeq(nextSeq++), time: 0, data: { turn: 3 } })).toBe(seeded)
  })

  it('drops an hour whose replacement empties it and keeps zero-usage hours out', () => {
    const state = foldTokenUsageDaily(header, SessionLogOffset(0), [
      attempt(HOUR_MS, 1, 1, chunk(HOUR_MS, 'usage')),
      // Replace the slot with zero usage in a later hour: the earlier hour empties
      // and the later one gains no all-zero entry.
      message(2 * HOUR_MS, 1, 1, { inputTokens: 0, outputTokens: 0 }),
    ])
    expect(state.hours).toEqual({})
  })

  it('produces state the schema accepts', () => {
    const state = foldTokenUsageDaily(header, SessionLogOffset(0), [
      message(HOUR_MS, 1, 1, USAGE_A),
      retryStarted(1, 2),
    ])
    expect(tokenUsageDailyStateSchemaParse(state)).toEqual(state)
  })
})

/** Parse through the declared schema, mirroring persisted-checkpoint decoding. */
function tokenUsageDailyStateSchemaParse(state: TokenUsageDailyState): TokenUsageDailyState {
  return tokenUsageDailyProjectionDefinition.stateSchema.parse(state)
}
