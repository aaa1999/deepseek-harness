/**
 * Shared settlement-usage vocabulary: the extractor for durable Assistant
 * settlements, the disjoint bucket projection, and its persisted schema.
 *
 * @module @deepseek-ai/dsh-token-meter/usage
 */

import { z } from 'zod'
import { lastAssistantStreamChunk, type TokenUsage } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-llm-retry/types'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { TokenUsageProjection } from './projection.ts'

/**
 * The usage one durable Assistant settlement reports for its attempt, if any:
 * `assistant/message` reads its settlement `usage`, other Assistant events the
 * last `usage` chunk embedded in their stream.
 * @param event - one committed Session event.
 * @returns the reported usage, or `undefined` when the event carries none.
 */
export function usageOf(event: SessionEvent): TokenUsage | undefined {
  if (event.type === 'assistant/message' && event.data.usage !== undefined) return event.data.usage
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return undefined
  return lastAssistantStreamChunk(event.data.stream, 'usage')?.usage
}

/**
 * Project one reported usage onto the four disjoint buckets.
 * @param usage - the provider-reported usage.
 * @returns uncached input, output, cache-read, and cache-write tokens.
 */
export function usageBucketsFrom(usage: TokenUsage): TokenUsageProjection {
  return {
    uncachedInputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: usage.cacheReadTokens ?? 0,
    cacheWriteTokens: usage.cacheWriteTokens ?? 0,
  }
}

/**
 * Compare two bucket projections field by field.
 * @param left - one bucket projection.
 * @param right - the other bucket projection.
 * @returns whether every bucket agrees.
 */
export function usageBucketsEqual(left: TokenUsageProjection, right: TokenUsageProjection): boolean {
  return left.uncachedInputTokens === right.uncachedInputTokens
    && left.outputTokens === right.outputTokens
    && left.cacheReadTokens === right.cacheReadTokens
    && left.cacheWriteTokens === right.cacheWriteTokens
}

/** The persisted schema of one bucket projection. */
export const usageBucketsSchema = z.object({
  uncachedInputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative(),
  cacheWriteTokens: z.number().int().nonnegative(),
}).strict()
