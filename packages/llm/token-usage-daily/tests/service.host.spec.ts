/** Rollup service behavior: live upserts, day grouping, backfill, and stream frames. */
import { afterEach, describe, expect, it } from 'vitest'
import { Context, FiberState } from '@deepseek-ai/cordis'
import { createLiveSession, MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import { createMessage, type TokenUsage } from '@deepseek-ai/dsh-llm'
import type { RetryId } from '@deepseek-ai/dsh-llm-retry/types'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Session, SessionEvent, SessionHeader, SessionId } from '@deepseek-ai/dsh-session'
import { SESSION_FORMAT_VERSION, SessionSeq } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import TokenUsageDaily from '../src/index.ts'
import type { Config } from '../src/index.ts'
import type { TokenUsageDailyView } from '../src/types.ts'

const HOUR_MS = 3_600_000
/** A fixed instant the synthetic stored logs bucket against. */
const STORED_NOW = 1_700_000_000_000 + 20 * HOUR_MS

const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

/** The schema defaults, which the Loader would fill in. */
const DEFAULT_CONFIG: Config = {
  historyDays: 30,
  writeEveryEvents: 1,
  writeIntervalMs: 0,
  backfill: true,
}

/** One stored-session corpus entry plus its raw log. */
interface StoredSession {
  header: SessionHeader
  events: SessionEvent[]
}

interface HarnessOptions {
  readonly pool?: MemoryMediaPool
  readonly config?: Partial<Config>
  readonly stored?: readonly StoredSession[]
}

interface HarnessRun {
  readonly ctx: Context
  readonly pool: MemoryMediaPool
  readonly service: TokenUsageDaily
  readonly session: Session
  readonly restart: (options?: HarnessOptions) => Promise<Omit<HarnessRun, 'restart' | 'stored' | 'session'>>
}

/** Wait for the serialized write chain to make a view assertion true. */
async function waitFor(assert: () => void): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      assert()
      return
    } catch {
      await new Promise(resolve => setImmediate(resolve))
    }
  }
  assert()
}

/** Append one usage-bearing `assistant/message` settlement to a live Session. */
function appendUsage(session: Session, usage: TokenUsage): void {
  session.append('assistant/message', {
    turn: 1,
    step: 1,
    message: createMessage({ role: 'assistant', content: [], source: { kind: 'model', provider: 'mock', model: 'mock' } }),
    stream: [{ type: 'chunk', time: 0, chunk: { type: 'usage', usage } }],
    usage,
  }, { surfaceOp: 'append' })
}

/** One synthetic retry record for the live Session's first step. */
function appendRetry(session: Session): void {
  session.append('llm/retry-started', {
    retryId: brandString<RetryId>(`retry-${String(session.seq)}`),
    turn: 1,
    step: 1,
    retry: 1,
  })
}

const assistantMessage = () => createMessage({ role: 'assistant', content: [], source: { kind: 'model', provider: 'mock', model: 'mock' } })

/** A synthetic stored log with one usage settlement a chosen number of hours before `STORED_NOW`. */
function storedSession(id: string, hoursBefore: number, usage: TokenUsage): StoredSession {
  const header: SessionHeader = {
    version: SESSION_FORMAT_VERSION,
    id: brandString<SessionId>(id),
    createdAt: STORED_NOW - 86_400_000,
    cwd: '/tmp',
    isSeeded: false,
  }
  const events: SessionEvent[] = [{
    type: 'assistant/message',
    seq: SessionSeq(0),
    time: STORED_NOW - hoursBefore * HOUR_MS,
    surfaceOp: 'append',
    data: {
      turn: 1,
      step: 1,
      message: assistantMessage(),
      stream: [{ type: 'chunk', time: 0, chunk: { type: 'usage', usage } }],
      usage,
    },
  }]
  return { header, events }
}

/**
 * Start the service over real Session projections and a memory storage domain,
 * with a scripted session corpus.
 * @param options - shared media, stored sessions, and service configuration.
 * @returns the composed context, service, live Session, and a restart over the same media.
 */
async function harness(options: HarnessOptions = {}): Promise<HarnessRun> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SessionStore)
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(Storage)
  const pool = options.pool ?? new MemoryMediaPool()
  ctx.effect(() => ctx.storage.backend.register('fixture', new MemoryStorageBackend(pool)))
  const facility = new DomainFacility(ctx, { backend: 'fixture' })
  ctx.effect(() => {
    const unmount = ctx.storage.mount('domain', facility)
    ctx.provide('storageDomain', facility)
    return async () => { await facility.closeAll(); unmount() }
  })
  const stored = options.stored ?? []
  ctx.provide('sessionQuery', {
    listSessions: async () => stored.map(entry => ({ header: entry.header, live: false, persisted: true })),
    readSession: async (sessionId: SessionId) => {
      const entry = stored.find(candidate => candidate.header.id === sessionId)
      if (entry === undefined) throw new Error(`no stored session ${sessionId}`)
      return { session: entry.header, inheritedEventCount: 0, events: [...entry.events] }
    },
  } as never)
  ctx.provide('typert', {} as never)
  const session = await createLiveSession(ctx, { id: brandString<SessionId>('token-usage-daily-live') })
  const fiber = ctx.plugin(TokenUsageDaily, { timezone: 'UTC', ...DEFAULT_CONFIG, ...options.config })
  await fiber.await()
  expect(fiber.state).toBe(FiberState.ACTIVE)
  const restart = async (restartOptions: HarnessOptions = {}): Promise<Omit<HarnessRun, 'restart' | 'stored' | 'session'>> => {
    await ctx.fiber.dispose()
    contexts.splice(contexts.indexOf(ctx), 1)
    return harness({ pool, stored: restartOptions.stored ?? stored, config: { ...options.config, ...restartOptions.config } })
  }
  return { ctx, pool, service: ctx.tokenUsageDaily, session, restart }
}

/** `recent` days keyed by date. */
function daysOf(view: TokenUsageDailyView): Map<string, { input: number; output: number }> {
  return new Map(view.days.map(day => [day.date, { input: day.uncachedInputTokens, output: day.outputTokens }]))
}

/** The UTC date key one whole-day offset from an epoch-millisecond instant. */
function utcDayKey(epochMs: number, dayOffset = 0): string {
  return new Date(epochMs + dayOffset * 86_400_000).toISOString().slice(0, 10)
}

describe('TokenUsageDaily rollup', () => {
  it('groups live Session usage into UTC days and zero-fills the window', async () => {
    const run = await harness({ config: { backfill: false } })
    const now = Date.now()
    appendUsage(run.session, { inputTokens: 100, outputTokens: 40 })
    await waitFor(() => {
      const view = run.service.recent(3, now)
      expect(view.timezone).toBe('UTC')
      expect(view.days).toHaveLength(3)
      expect(daysOf(view).get(utcDayKey(now))).toEqual({ input: 100, output: 40 })
      expect(daysOf(view).get(utcDayKey(now, -1))).toEqual({ input: 0, output: 0 })
    })
  })

  it('upserts whole rows, so a retried step adds its final attempt instead of double-counting it', async () => {
    const run = await harness({ config: { backfill: false } })
    const now = Date.now()
    appendUsage(run.session, { inputTokens: 100, outputTokens: 40 })
    appendRetry(run.session)
    appendUsage(run.session, { inputTokens: 100, outputTokens: 40 })
    await waitFor(() => {
      expect(daysOf(run.service.recent(3, now)).get(utcDayKey(now))).toEqual({ input: 200, output: 80 })
    })
  })

  it('serves a persisted row unchanged across a restart', async () => {
    const first = await harness({ config: { backfill: false } })
    const now = Date.now()
    appendUsage(first.session, { inputTokens: 100, outputTokens: 40 })
    await waitFor(() => {
      expect(daysOf(first.service.recent(3, now)).get(utcDayKey(now))).toEqual({ input: 100, output: 40 })
    })
    const second = await first.restart({ config: { backfill: false } })
    expect(daysOf(second.service.recent(3, now)).get(utcDayKey(now))).toEqual({ input: 100, output: 40 })
  })

  it('backfills stored Sessions the rollup has never counted, once', async () => {
    const run = await harness({
      config: { backfill: true },
      stored: [storedSession('stored-recent', 2, { inputTokens: 500, outputTokens: 50 })],
    })
    await waitFor(() => {
      expect(daysOf(run.service.recent(30, STORED_NOW)).get(utcDayKey(STORED_NOW))).toEqual({ input: 500, output: 50 })
    })
    // A restart over the same media keeps the row and does not recount it.
    const restarted = await run.restart()
    expect(daysOf(restarted.service.recent(30, STORED_NOW)).get(utcDayKey(STORED_NOW))).toEqual({ input: 500, output: 50 })
  })

  it('excludes hours outside the window and rejects an invalid window', async () => {
    const run = await harness({
      config: { backfill: true },
      stored: [storedSession('stored-old', 24 * 10, { inputTokens: 500, outputTokens: 50 })],
    })
    await waitFor(() => {
      expect(daysOf(run.service.recent(30, STORED_NOW)).get(utcDayKey(STORED_NOW, -10))).toEqual({ input: 500, output: 50 })
    })
    expect(daysOf(run.service.recent(3, STORED_NOW)).get(utcDayKey(STORED_NOW))).toEqual({ input: 0, output: 0 })
    expect(() => run.service.recent(0, STORED_NOW)).toThrow(/from 1 to 366/)
    expect(() => run.service.recent(367, STORED_NOW)).toThrow(/from 1 to 366/)
  })

  it('streams the configured window and republishes after committed writes', async () => {
    const run = await harness({ config: { backfill: false, historyDays: 2 } })
    const controller = new AbortController()
    const seen: TokenUsageDailyView[] = []
    const done = (async () => {
      for await (const view of run.service.watch(controller.signal)) seen.push(view)
    })()
    try {
      const now = Date.now()
      appendUsage(run.session, { inputTokens: 100, outputTokens: 40 })
      await waitFor(() => {
        expect(seen.length).toBeGreaterThanOrEqual(2)
        expect(seen[0]!.days).toHaveLength(2)
        expect(daysOf(seen.at(-1)!).get(utcDayKey(now))).toEqual({ input: 100, output: 40 })
      })
    } finally {
      controller.abort()
      await done
    }
  })
})
