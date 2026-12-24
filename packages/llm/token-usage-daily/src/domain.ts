/**
 * Durable state of the cross-session daily-usage rollup: one hour-bucketed
 * usage row per Session, whole-row upserted from the `tokenUsageDaily`
 * projection so replays and re-delivered events cannot double-count.
 *
 * @module @deepseek-ai/dsh-token-usage-daily/domain
 */

import { defineDomain, type DomainTableSpec } from '@deepseek-ai/dsh-storage-domain'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { z } from 'zod'
import type { TokenUsageProjection } from '@deepseek-ai/dsh-token-meter'
import { usageBucketsSchema } from '@deepseek-ai/dsh-token-meter/usage'

/**
 * One Session's latest hour-bucketed usage snapshot. `hours` keys are decimal
 * epoch-hour strings; a row exists only while the Session has usage.
 */
export interface TokenUsageDailySessionRow {
  readonly hours: Readonly<Record<string, TokenUsageProjection>>
}

const sessions: DomainTableSpec<SessionId, TokenUsageDailySessionRow> = {
  valueSchema: z.object({ hours: z.record(z.string(), usageBucketsSchema) }).strict(),
}

/** Per-Session usage rows; totals are derived on read by grouping hours into days. */
export const tokenUsageDailyDomain = defineDomain({
  name: 'token_usage_daily',
  version: 1,
  tables: { sessions },
})
