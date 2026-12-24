/**
 * Client-safe view vocabulary of the daily-usage rollup; nothing here reaches
 * a Host-only symbol, so the Remote client face reads the same types.
 *
 * @module @deepseek-ai/dsh-token-usage-daily/types
 */

/** One day's summed usage in the presentation timezone. */
export interface TokenUsageDailyDay {
  /** `YYYY-MM-DD` in the serving timezone. */
  readonly date: string
  readonly uncachedInputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheWriteTokens: number
}

/** Whole daily-usage view: the serving timezone and its window of days, ascending by date. */
export interface TokenUsageDailyView {
  /** IANA timezone the `date` keys are computed in. */
  readonly timezone: string
  readonly days: readonly TokenUsageDailyDay[]
}
