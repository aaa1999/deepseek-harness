/**
 * The human-facing `/token-usage` command: prints recent day-grouped token
 * usage read from `ctx.tokenUsageDaily`. The handler runs without a model
 * turn and its output never enters a model request.
 *
 * @module @deepseek-ai/dsh-command-token-usage
 */

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands/types'
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import type { TokenUsageDailyDay } from '@deepseek-ai/dsh-token-usage-daily'

/** Largest window the command accepts, matching `tokenUsageDaily.recent`. */
const MAX_DAYS = 366

/** Window shown when the command runs without an argument. */
export interface Config {
  /** Days the printed table covers when the day argument is absent. */
  days: number
}

export const name = 'command-token-usage'
export const inject = ['commands', 'tokenUsageDaily']

export const Config: Schema<Config> = Schema.object({
  days: Schema.natural().min(1).max(MAX_DAYS).default(7)
    .description('Days shown when the command runs without an argument.'),
})

const USAGE = 'Usage: /token-usage [days] — days must be an integer from 1 to 366.'

const numberFormat = new Intl.NumberFormat('en-US')

/** Column headers over the per-day bucket values. */
const HEADERS = ['Date', 'Input', 'Cache read', 'Cache write', 'Output', 'Total'] as const

/**
 * Render one day row; `total` sums the four disjoint buckets.
 * @param day - one served day.
 * @returns the row's cell texts.
 */
function cellsOf(day: TokenUsageDailyDay): string[] {
  const total = day.uncachedInputTokens + day.outputTokens + day.cacheReadTokens + day.cacheWriteTokens
  return [
    day.date,
    numberFormat.format(day.uncachedInputTokens),
    numberFormat.format(day.cacheReadTokens),
    numberFormat.format(day.cacheWriteTokens),
    numberFormat.format(day.outputTokens),
    numberFormat.format(total),
  ]
}

/**
 * Lay the header and day rows out as aligned text columns.
 * @param rows - cell texts per day, oldest first.
 * @returns the rendered table lines.
 */
function renderTable(rows: readonly string[][]): string[] {
  const widths = HEADERS.map((header, column) => Math.max(
    header.length,
    ...rows.map(row => row[column]?.length ?? 0),
  ))
  const line = (cells: readonly string[]): string => cells
    .map((cell, column) => column === 0 ? cell.padEnd(widths[column] ?? 0) : cell.padStart(widths[column] ?? 0))
    .join('  ')
  return [line(HEADERS), line(widths.map(width => '-'.repeat(width))), ...rows.map(line)]
}

/**
 * Print the requested day window of cross-session daily usage.
 * @param ctx - Host context carrying the daily-usage rollup.
 * @param invocation - receiving agent, raw command input, and UI cancellation.
 * @param config - validated command configuration.
 * @returns the rendered table, or a usage error for an invalid day argument.
 */
function executeTokenUsageCommand(ctx: Context, invocation: CommandInvocation, config: Config): CommandResult {
  const raw = invocation.rawInput.trim()
  const days = raw.length === 0 ? config.days : Number(raw)
  if (!Number.isSafeInteger(days) || days < 1 || days > MAX_DAYS) {
    return { kind: 'error', text: USAGE }
  }
  const view = ctx.tokenUsageDaily.recent(days)
  const header = `Daily token usage over the last ${String(days)} ${days === 1 ? 'day' : 'days'} (${view.timezone}):`
  return { kind: 'success', text: [header, '', ...renderTable(view.days.map(cellsOf))].join('\n') }
}

/**
 * Register the global `/token-usage` command for every composed command adapter.
 * @param ctx - Host context carrying the daily-usage rollup.
 * @param config - validated configuration.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.commands.register({
    definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-token-usage'),
    name: 'token-usage',
    description: 'Show daily token usage across sessions',
    input: { hint: '[days]' },
    recordInput: false,
    handler: invocation => executeTokenUsageCommand(ctx, invocation, config),
  })
}
