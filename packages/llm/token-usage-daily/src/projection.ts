/**
 * Pure folds for hour-bucketed daily token usage: the per-Session unit the
 * rollup service upserts into its storage domain.
 *
 * @module @deepseek-ai/dsh-token-usage-daily/projection
 */

import { z } from 'zod'
import { lastAssistantStreamChunk } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-llm-retry/types'
import { usageBucketsEqual, usageBucketsFrom, usageBucketsSchema, usageOf } from '@deepseek-ai/dsh-token-meter/usage'
import type { TokenUsageProjection } from '@deepseek-ai/dsh-token-meter'
import type { SessionEvent, SessionHeader, SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'

/** Length of one bucketing hour in milliseconds. */
const HOUR_MS = 3_600_000

/** The hour index an epoch-millisecond timestamp falls into. */
const hourOf = (time: number): number => Math.floor(time / HOUR_MS)

/** The slot marking the attempt a later same-step settlement replaces. */
interface DailyUsageSlot {
  readonly turn: number
  readonly step: number
  readonly hour: number
  readonly buckets: TokenUsageProjection
}

/**
 * The daily-usage unit's state schema — the one definition of the state
 * shape; the state type is inferred from it. `hours` keys are decimal
 * epoch-hour strings because JSON round-trips number-keyed records to
 * strings.
 */
const tokenUsageDailyStateSchema = z.object({
  hours: z.record(z.string(), usageBucketsSchema),
  last: z.object({
    turn: z.number().int().nonnegative(),
    step: z.number().int().nonnegative(),
    hour: z.number().int().nonnegative(),
    buckets: usageBucketsSchema,
  }).nullable(),
}).strict()

/** The daily-usage unit's state: hour buckets plus the retry-replacement slot. */
export type TokenUsageDailyState = z.infer<typeof tokenUsageDailyStateSchema>

const zeroBuckets = (): TokenUsageProjection => ({
  uncachedInputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
})

/**
 * Add one signed bucket delta to an hour, creating no entry for an all-zero
 * delta and dropping the entry when it returns to zero, so the record stays
 * proportional to hours with usage.
 * @param hours - the hour record the delta applies to.
 * @param hour - the epoch-hour index the delta belongs to.
 * @param delta - signed bucket movement; a replacement subtracts the slot it closes.
 * @returns the next hour record.
 */
function addHourDelta(
  hours: Readonly<Record<string, TokenUsageProjection>>,
  hour: number,
  delta: TokenUsageProjection,
): Record<string, TokenUsageProjection> {
  const key = String(hour)
  const current = hours[key]
  if (current === undefined) {
    return usageBucketsEqual(delta, zeroBuckets()) ? { ...hours } : { ...hours, [key]: { ...delta } }
  }
  const next: TokenUsageProjection = {
    uncachedInputTokens: current.uncachedInputTokens + delta.uncachedInputTokens,
    outputTokens: current.outputTokens + delta.outputTokens,
    cacheReadTokens: current.cacheReadTokens + delta.cacheReadTokens,
    cacheWriteTokens: current.cacheWriteTokens + delta.cacheWriteTokens,
  }
  if (usageBucketsEqual(next, zeroBuckets())) {
    const { [key]: _zeroed, ...rest } = hours
    return rest
  }
  return { ...hours, [key]: next }
}

/**
 * Token-usage-daily's host-only session projection unit.
 *
 * The fold mirrors `tokenUsage`'s settlement semantics exactly — each v2
 * Assistant settlement contributes the last usage sample embedded in its
 * stream, `llm/retry-started` or a finished `assistant/attempt` closes the
 * replacement slot, and a same-slot successor replaces instead of adds — but
 * the contribution lands in the UTC epoch hour of the settlement event, so
 * the state carries no presentation timezone and stays checkpoint-stable
 * under any day-grouping the reader applies. A replacement crossing an hour
 * boundary subtracts from the slot's recorded hour, not the successor's.
 *
 * State grows one entry per epoch hour with usage — linear, but a Session
 * gains at most one entry per clock hour and entries with zero usage drop
 * out, so the cost stays negligible next to the log itself. The cross-session
 * rollup owns read-window retention.
 */
export const tokenUsageDailyProjectionDefinition: ProjectionDefinition<'tokenUsageDaily', TokenUsageDailyState> = {
  key: 'tokenUsageDaily',
  stateVersion: 1,
  stateSchema: tokenUsageDailyStateSchema,
  init: () => ({ hours: {}, last: null }),
  apply: (state: TokenUsageDailyState, event: SessionEvent): TokenUsageDailyState => {
    /* jscpd:ignore-start -- this fold deliberately mirrors token-meter's
       settlement semantics statement for statement; the daily unit must not
       drift from the `tokenUsage` fold it aggregates. */
    if (event.type === 'llm/retry-started') {
      return state.last?.turn === event.data.turn && state.last.step === event.data.step
        ? { ...state, last: null }
        : state
    }
    if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return state
    const sample = usageOf(event)
    if (sample === undefined) return state
    const { turn, step } = event.data
    const buckets = usageBucketsFrom(sample)
    const hour = hourOf(event.time)
    const previous = state.last !== null && state.last.turn === turn && state.last.step === step
      ? state.last
      : undefined
    const last: DailyUsageSlot | null = event.type === 'assistant/attempt' && lastAssistantStreamChunk(event.data.stream, 'finish') !== undefined
      ? null
      : { turn, step, hour, buckets }
    if (previous !== undefined && usageBucketsEqual(previous.buckets, buckets)) {
      return last === null ? { ...state, last } : state
    }

    let hours: Record<string, TokenUsageProjection> = { ...state.hours }
    if (previous !== undefined) hours = addHourDelta(hours, previous.hour, negate(previous.buckets))
    hours = addHourDelta(hours, hour, buckets)
    return { hours, last }
    /* jscpd:ignore-end */
  },
}

/** Pointwise negation of one bucket set. */
function negate(buckets: TokenUsageProjection): TokenUsageProjection {
  return {
    uncachedInputTokens: -buckets.uncachedInputTokens,
    outputTokens: -buckets.outputTokens,
    cacheReadTokens: -buckets.cacheReadTokens,
    cacheWriteTokens: -buckets.cacheWriteTokens,
  }
}

/**
 * Fold one stored log into its daily-usage state without the projection
 * registry; the backfill path replays cold logs this way.
 * @param header - the Session's immutable header.
 * @param inheritedEventCount - exact fork-inherited prefix length.
 * @param events - the Session's raw events in seq order.
 * @returns the state covering every given event.
 */
export function foldTokenUsageDaily(
  header: SessionHeader,
  inheritedEventCount: SessionLogOffset,
  events: readonly SessionEvent[],
): TokenUsageDailyState {
  let state = tokenUsageDailyProjectionDefinition.init(header, inheritedEventCount)
  for (const event of events) state = tokenUsageDailyProjectionDefinition.apply(state, event)
  return state
}
