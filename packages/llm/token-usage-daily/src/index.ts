/**
 * Cross-session daily token usage: the `tokenUsageDaily` Host Remote serving
 * day-grouped usage totals over every Session's hour-bucketed projection
 * snapshot. Live Sessions upsert their whole row on a throttled cadence and
 * at disposal, so replays and re-delivered events cannot double-count; a
 * one-time backfill folds stored logs the rollup has never seen.
 *
 * @module @deepseek-ai/dsh-token-usage-daily
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-llm-retry/types'
import type {} from '@deepseek-ai/dsh-session-query'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { Session, SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { TokenUsageProjection } from '@deepseek-ai/dsh-token-meter'
import { tokenUsageDailyDomain } from './domain.ts'
import { foldTokenUsageDaily, tokenUsageDailyProjectionDefinition } from './projection.ts'
import type { TokenUsageDailyState } from './projection.ts'
import type { TokenUsageDailyDay, TokenUsageDailyView } from './types.ts'

export type { TokenUsageDailyDay, TokenUsageDailyView } from './types.ts'
export type { TokenUsageDailySessionRow } from './domain.ts'
export type { TokenUsageDailyState } from './projection.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Cross-session daily token usage aggregation. */
    tokenUsageDaily: TokenUsageDaily
  }
}

/** Rollup cadence and presentation choices. */
export interface Config {
  /** IANA timezone the served `date` keys are computed in; the host's local timezone when absent. */
  timezone?: string
  /** Days the Remote view serves and zero-fills, ending today. */
  historyDays: number
  /** Usage-bearing events a live Session accumulates before its row is upserted. */
  writeEveryEvents: number
  /** Elapsed milliseconds after a live Session's last upsert that let its next usage-bearing event upsert immediately. */
  writeIntervalMs: number
  /** Whether startup folds stored Sessions the rollup has never counted. */
  backfill: boolean
}

type TokenUsageDailyDomain = Domain<typeof tokenUsageDailyDomain>

/** Largest day window `recent` serves. */
const MAX_RECENT_DAYS = 366

/**
 * Resolve the serving timezone explicitly, rejecting unknown IANA names at
 * load time.
 * @param requested - configured timezone, or `undefined` for the host's local one.
 * @returns the resolved IANA timezone name.
 */
function resolveTimezone(requested: string | undefined): string {
  const timezone = requested ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  // Constructing a formatter throws on an unknown name; nothing is cached from it.
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
  return timezone
}

/** Live-cadence bookkeeping for one Session between row upserts. */
interface SessionCadence {
  events: number
  lastWriteAt: number
}

/** Accumulator for one day while a view is being built. */
interface DayAccumulator {
  uncachedInputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

/** A zeroed day accumulator. */
const zeroDay = (): DayAccumulator => ({ uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })

/** Host service behind the `tokenUsageDaily` Remote namespace. */
export default class TokenUsageDaily extends TypertRemoteService {
  static inject = ['sessionProjections', 'storageDomain', 'sessionQuery', 'sessions', 'typert']
  static Config: Schema<Config> = Schema.object({
    timezone: Schema.string()
      .description('IANA timezone the daily totals are grouped in; the host local timezone when unset.'),
    historyDays: Schema.natural().default(30)
      .description('Days the Remote view serves and zero-fills, ending today.'),
    writeEveryEvents: Schema.natural().default(25)
      .description('Usage-bearing events a live Session accumulates before its daily-usage row is upserted.'),
    writeIntervalMs: Schema.natural().default(30_000)
      .description('Elapsed milliseconds after a Session row upsert that lets the next usage-bearing event upsert immediately.'),
    backfill: Schema.boolean().default(true)
      .description('Fold stored Sessions the rollup has never counted at startup.'),
  })

  private readonly timezone: string
  private readonly dayFormat: Intl.DateTimeFormat
  private readonly listeners = new Set<() => void>()
  private readonly cadence = new WeakMap<Session, SessionCadence>()
  private view: TokenUsageDailyView
  private writes: Promise<void> = Promise.resolve()
  private stopping = false
  /** The open storage domain; unset until init opens it and after teardown closes it. */
  private domain: TokenUsageDailyDomain | undefined
  private handle!: ProjectionHandle<TokenUsageDailyState>

  /**
   * @param ctx - Host services owning projections, storage, and the session corpus.
   * @param config - validated configuration.
   */
  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'tokenUsageDaily')
    this.timezone = resolveTimezone(config.timezone)
    this.dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: this.timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
    this.view = { timezone: this.timezone, days: [] }
    ctx.on('session/event', (session, event) => { this.observe(session, event) })
    ctx.on('session/disposed', (session) => { this.upsert(session) })
  }

  protected async [Service.init](): Promise<void> {
    const ctx = this.ctx
    ctx.effect(() => async () => {
      this.stopping = true
      // Open streams end, so a browser reopens them on the next instance.
      for (const listener of [...this.listeners]) listener()
      await this.writes
      const domain = this.domain
      this.domain = undefined
      await domain?.close()
    }, 'token-usage-daily: storage')
    const setup = (async () => {
      this.handle = await ctx.sessionProjections.register(tokenUsageDailyProjectionDefinition)
      this.domain = await ctx.storageDomain.open(tokenUsageDailyDomain)
      return this.domain
    })()
    // Writes of Session events observed while startup awaits wait for the domain; a failed registration or open drops them.
    this.writes = setup.then(() => undefined, () => undefined)
    await setup
    this.publish()
    if (this.config.backfill) {
      await this.enqueue(backfillDomain => this.backfillDomain(backfillDomain))
      this.publish()
    }
  }

  /**
   * Stream the configured history window: one view on open, then one after
   * each committed rollup write, until the carrier closes the stream or the
   * service stops.
   * @param signal - cancellation owned by the Remote stream carrier.
   * @returns whole-view frames.
   */
  @Remote({ mode: 'stream' })
  async *watch(signal: AbortSignal): AsyncIterable<TokenUsageDailyView> {
    // Every publication replaces `view`, so identity coalesces bursts.
    let sent: TokenUsageDailyView | undefined
    /* jscpd:ignore-start -- the coalescing watch loop follows the established
       Remote view-stream shape (session-auto-resume); diverging it here would
       hide that both streams obey the same carrier contract. */
    while (!signal.aborted && !this.stopping) {
      if (this.view !== sent) {
        sent = this.view
        yield sent
        continue
      }
      await new Promise<void>((resolve) => {
        const wake = (): void => {
          this.listeners.delete(wake)
          signal.removeEventListener('abort', wake)
          resolve()
        }
        this.listeners.add(wake)
        signal.addEventListener('abort', wake, { once: true })
      })
    }
    /* jscpd:ignore-end */
  }

  /**
   * Read one day window on demand; the command surface reads this directly
   * without a Remote round trip.
   * @param days - window length in days ending today; an integer from 1 to 366.
   * @param now - wall clock the window ends at.
   * @returns the serving timezone and its days, ascending by date.
   */
  recent(days: number, now: number = Date.now()): TokenUsageDailyView {
    if (!Number.isSafeInteger(days) || days < 1 || days > MAX_RECENT_DAYS) {
      throw new Error(`tokenUsageDaily.recent: days must be an integer from 1 to ${String(MAX_RECENT_DAYS)}, got ${String(days)}`)
    }
    return this.buildView(days, now)
  }

  /** The `YYYY-MM-DD` key one epoch hour lands on in the serving timezone. */
  private dayKeyOfHour(hour: number): string {
    return this.dayFormat.format(new Date(hour * 3_600_000))
  }

  /**
   * The ascending window keys ending today, derived by formatting the same
   * hours the rows bucket, so a DST shift cannot desynchronize the two.
   * @param days - window length.
   * @param now - wall clock the window ends at.
   * @returns `days` distinct date keys, oldest first.
   */
  private windowKeys(days: number, now: number): string[] {
    const keys: string[] = []
    const seen = new Set<string>()
    const endHour = Math.floor(now / 3_600_000)
    for (let hour = endHour - 24 * days - 1; hour <= endHour; hour++) {
      const key = this.dayKeyOfHour(hour)
      if (!seen.has(key)) {
        seen.add(key)
        keys.push(key)
      }
    }
    return keys.slice(-days)
  }

  /**
   * Group every stored row's hours into the window days of the serving
   * timezone. Summing whole rows on read keeps a timezone change a pure
   * presentation change: no stored aggregate can drift from the rows.
   * @param days - window length in days ending today.
   * @param now - wall clock the window ends at.
   * @returns the whole view for the window.
   */
  private buildView(days: number, now: number): TokenUsageDailyView {
    const keys = this.windowKeys(days, now)
    const byDate = new Map<string, DayAccumulator>(keys.map(key => [key, zeroDay()]))
    const domain = this.domain
    if (domain !== undefined) {
      for (const [, row] of domain.table('sessions').entries()) {
        for (const [hour, buckets] of Object.entries(row.hours)) {
          const date = this.dayKeyOfHour(Number(hour))
          const day = byDate.get(date)
          if (day === undefined) continue
          day.uncachedInputTokens += buckets.uncachedInputTokens
          day.outputTokens += buckets.outputTokens
          day.cacheReadTokens += buckets.cacheReadTokens
          day.cacheWriteTokens += buckets.cacheWriteTokens
        }
      }
    }
    const daysOut: TokenUsageDailyDay[] = keys.map(date => ({ date, ...byDate.get(date) ?? zeroDay() }))
    return { timezone: this.timezone, days: daysOut }
  }

  /**
   * Count a live Session's usage-bearing events against the write cadence
   * and upsert its row when a threshold releases.
   * @param session - the Session the event committed to.
   * @param event - the committed event; only usage-bearing types count.
   */
  private observe(session: Session, event: SessionEvent): void {
    if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt' && event.type !== 'llm/retry-started') return
    const cadence = this.cadence.get(session) ?? { events: 0, lastWriteAt: 0 }
    cadence.events += 1
    const now = Date.now()
    if (cadence.events >= this.config.writeEveryEvents || now - cadence.lastWriteAt >= this.config.writeIntervalMs) {
      this.cadence.delete(session)
      this.upsert(session, now)
    } else {
      this.cadence.set(session, cadence)
    }
  }

  /**
   * Queue one Session's whole-row upsert from its current projection state.
   * The snapshot is read at queue time; a Session that keeps producing events
   * upserts again on the next cadence release.
   * @param session - the Session whose row is rewritten.
   * @param at - cadence clock value recorded for the Session.
   */
  private upsert(session: Session, at: number = Date.now()): void {
    this.cadence.set(session, { events: 0, lastWriteAt: at })
    const sessionId = session.id
    let hours: Readonly<Record<string, TokenUsageProjection>>
    try {
      hours = this.handle.stateOf(session).hours
    } catch (error) {
      this.ctx.logger.warn(`token-usage-daily: reading the daily-usage projection for session ${sessionId} failed; its row stays at the last upsert`, error)
      return
    }
    void this.enqueue(async domain => this.writeRow(domain, sessionId, hours))
  }

  /**
   * Write one Session's row unless it would create an empty one.
   * @param domain - the open rollup domain.
   * @param sessionId - the Session whose row is written.
   * @param hours - the Session's hour-bucketed usage snapshot.
   */
  private async writeRow(
    domain: TokenUsageDailyDomain,
    sessionId: SessionId,
    hours: Readonly<Record<string, TokenUsageProjection>>,
  ): Promise<void> {
    if (Object.keys(hours).length === 0 && domain.table('sessions').get(sessionId) === undefined) return
    await domain.table('sessions').put(sessionId, { hours })
  }

  /**
   * Fold every stored Session the rollup has never counted. Per-Session
   * failures are contained: the Session stays uncounted and is retried on
   * the next startup, while live Sessions take the ordinary upsert path.
   * @param domain - the open rollup domain.
   */
  private async backfillDomain(domain: TokenUsageDailyDomain): Promise<void> {
    const known = new Set<SessionId>([...domain.table('sessions').entries()].map(([sessionId]) => sessionId))
    const records = await this.ctx.sessionQuery.listSessions()
    for (const record of records) {
      const sessionId = record.header.id
      if (known.has(sessionId)) continue
      const live = this.ctx.sessions.get(sessionId)
      if (live !== undefined) {
        try {
          await this.writeRow(domain, sessionId, this.handle.stateOf(live).hours)
        } catch (error) {
          this.ctx.logger.warn(`token-usage-daily: reading the daily-usage projection for live session ${sessionId} failed; its row stays at the last upsert`, error)
        }
        continue
      }
      try {
        const log = await this.ctx.sessionQuery.readSession(sessionId)
        const state = foldTokenUsageDaily(log.session, log.inheritedEventCount, log.events)
        await this.writeRow(domain, sessionId, state.hours)
      } catch (error) {
        this.ctx.logger.warn(`token-usage-daily: backfill skipped session ${sessionId}; its usage stays out of the daily totals until it is live again`, error)
      }
    }
  }

  /**
   * Serialize one rollup write behind earlier ones and publish after it
   * commits. The stored chain swallows failures — the next upsert rewrites
   * the whole row, so a dropped write self-heals — while the returned
   * promise still rejects to a caller that awaits the result.
   * @param job - the write to run against the open domain.
   * @returns the run's own outcome.
   */
  private enqueue(job: (domain: TokenUsageDailyDomain) => Promise<void>): Promise<void> {
    const run = this.writes.then(async () => {
      const domain = this.domain
      if (domain === undefined) return
      await job(domain)
      this.publish()
    })
    this.writes = run.catch((error: unknown) => {
      this.ctx.logger.warn('token-usage-daily: rollup write failed; the next write rewrites the whole row from the latest projection state', error)
    })
    return run
  }

  /** Rebuild the served view and wake every open stream. */
  private publish(): void {
    this.view = this.buildView(this.config.historyDays, Date.now())
    for (const listener of [...this.listeners]) listener()
  }
}
