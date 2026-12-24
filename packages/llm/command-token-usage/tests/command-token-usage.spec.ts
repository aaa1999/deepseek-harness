/** `/token-usage` registration, argument validation, and rendered output through the real command registry. */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import type { Agent, AgentStatus } from '@deepseek-ai/dsh-agent'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createLiveSession, MemorySessionDataService, unsupportedInbox, unsupportedModel, registerTestAgent } from '@deepseek-ai/dsh-agent-loop-testkit'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import * as commandTokenUsage from '@deepseek-ai/dsh-command-token-usage'
import type { TokenUsageDailyView } from '@deepseek-ai/dsh-token-usage-daily'

const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

/** One scripted daily view the stubbed rollup serves. */
const VIEW: TokenUsageDailyView = {
  timezone: 'UTC',
  days: [
    { date: '2026-12-23', uncachedInputTokens: 1_000, outputTokens: 200, cacheReadTokens: 50, cacheWriteTokens: 0 },
    { date: '2026-12-24', uncachedInputTokens: 2_500, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 25 },
  ],
}

interface Harness {
  readonly ctx: Context
  readonly agent: Agent
  readonly session: Session
  readonly recent: (days: number, now: number) => TokenUsageDailyView
  readonly plugin: Awaited<ReturnType<Context['plugin']>>
}

/** Build a live idle agent over a store-owned session, as an app's spine does. */
async function stubAgent(ctx: Context, id: string): Promise<{ agent: Agent; session: Session }> {
  const session = await createLiveSession(ctx, { id: brandString<SessionId>(id) })
  let status: AgentStatus = 'idle'
  const agent: Agent = {
    id: session.id,
    options: {},
    session,
    model: unsupportedModel(),
    inbox: unsupportedInbox(),
    ctx: new Context(),
    get status() { return status },
    send: () => {},
    followup: () => {},
    wake: () => {},
    steer: () => {},
    inject: () => {},
    cancel() { status = 'idle' },
    runMaintenance: task => task(new AbortController().signal),
    whenIdle() { return Promise.resolve() },
  }
  return { agent, session }
}

async function harness(): Promise<Harness> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(CommandRuntime)
  await ctx.plugin(SessionStore)
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  const recent = (days: number, _now: number): TokenUsageDailyView => {
    if (!Number.isSafeInteger(days) || days < 1 || days > 366) {
      throw new Error(`tokenUsageDaily.recent: days must be an integer from 1 to 366, got ${String(days)}`)
    }
    return { timezone: VIEW.timezone, days: VIEW.days.slice(-days) }
  }
  ctx.provide('tokenUsageDaily', { recent } as never)
  const plugin = await ctx.plugin(commandTokenUsage)
  const { agent, session } = await stubAgent(ctx, `command-token-usage-${Math.random()}`)
  await registerTestAgent(ctx, agent)
  return { ctx, agent, session, recent, plugin }
}

/** Execute `/token-usage` through the same registry boundary as a UI adapter. */
async function run(test: Harness, suffix = ''): Promise<{ kind: string; text?: string }> {
  const settled = await test.ctx.commands.execute(
    test.agent,
    `/token-usage${suffix}`,
    [],
    new AbortController().signal,
  )
  if (settled === undefined) throw new Error('token-usage command was not registered')
  return settled.result
}

describe('@deepseek-ai/dsh-command-token-usage registration', () => {
  it('registers one global command with Loader-safe exports and disposes it', async () => {
    const test = await harness()
    expect(commandTokenUsage.name).toBe('command-token-usage')
    expect(commandTokenUsage.inject).toEqual(['commands', 'tokenUsageDaily'])
    expect('default' in commandTokenUsage).toBe(false)
    const loader = Object.create(Loader.prototype) as Loader
    expect(loader.unwrapExports(commandTokenUsage)).toBe(commandTokenUsage)
    expect(test.ctx.commands.list(test.agent)).toContainEqual({
      definitionId: '@deepseek-ai/dsh-command-token-usage',
      name: 'token-usage',
      description: 'Show daily token usage across sessions',
      input: { hint: '[days]' },
    })
    expect(test.ctx.commands.find(test.agent, 'token-usage')).toMatchObject({ recordInput: false })
    await test.plugin.dispose()
    expect(test.ctx.commands.find(test.agent, 'token-usage')).toBeUndefined()
  })
})

describe('/token-usage output', () => {
  it('prints the configured default window as aligned columns', async () => {
    const test = await harness()
    const result = await run(test)
    expect(result).toEqual({
      kind: 'success',
      text: [
        'Daily token usage over the last 7 days (UTC):',
        '',
        'Date        Input  Cache read  Cache write  Output  Total',
        '----------  -----  ----------  -----------  ------  -----',
        '2026-12-23  1,000          50            0     200  1,250',
        '2026-12-24  2,500           0           25     300  2,825',
      ].join('\n'),
    })
  })

  it('narrows the window to the day argument', async () => {
    const test = await harness()
    const result = await run(test, ' 1 ')
    expect(result.kind).toBe('success')
    expect(result.text).toContain('over the last 1 day (UTC):')
    expect(result.text).toContain('2026-12-24')
    expect(result.text).not.toContain('2026-12-23')
  })

  it('rejects a non-integer or out-of-range day argument', async () => {
    const test = await harness()
    for (const suffix of ['abc', '0', '400', '-1', '1.5']) {
      await expect(run(test, ` ${suffix}`)).resolves.toEqual({
        kind: 'error',
        text: 'Usage: /token-usage [days] — days must be an integer from 1 to 366.',
      })
    }
  })

  it('leaves no command events beyond the registry bookkeeping', async () => {
    const test = await harness()
    await run(test)
    const types = test.session.snapshotEvents().map(event => event.type)
    expect(types.filter(type => type !== 'command/run' && type !== 'command/done')).toEqual([])
  })
})
