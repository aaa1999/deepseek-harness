/** Cross-session daily usage: the Remote view stream feeding the Statistics panel's summary. */

import type { Context } from '@deepseek-ai/cordis'
import type { RemoteStream } from '@deepseek-ai/dsh-api-gateway/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { TokenUsageDailyView } from '@deepseek-ai/dsh-token-usage-daily/types'

/** First delay before reopening a stream that failed terminally; each further failure doubles it. */
const RETRY_BASE_MS = 1_000
/** Longest delay between reopening attempts. */
const RETRY_MAX_MS = 30_000

/**
 * Follow the Host's daily-usage view into `view`. The store holds `null` until
 * the first frame and returns to it while no stream is open, so the panel's
 * section appears only while it has data to show.
 * @param ctx - client context injecting the `tokenUsageDaily` Remote namespace.
 * @param view - the store receiving the latest served view.
 * @returns the disposer stopping the stream.
 */
export function followDailyUsage(
  ctx: Context,
  view: SnapshotStore<TokenUsageDailyView | null>,
): () => void {
  let stream: RemoteStream<TokenUsageDailyView> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let failures = 0
  let stopped = false
  const open = async (): Promise<void> => {
    const current = ctx.remote.$stream<TokenUsageDailyView>({
      name: 'Daily token usage',
      open: signal => ctx.remote.tokenUsageDaily.watch(signal),
      ended: () => new Error('tokenUsageDaily view stream ended'),
    })
    stream = current
    try {
      for await (const frame of current) {
        failures = 0
        view.set(frame.value)
        frame.accept()
      }
    } catch (error) {
      if (!stopped) ctx.logger.info('client-ui-stats: daily-usage stream stopped; reopening it', error)
    }
    await current.dispose()
    if (stopped) return
    view.set(null)
    timer = setTimeout(() => { void open() }, Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** failures++))
  }
  void open()
  return () => {
    stopped = true
    clearTimeout(timer)
    void stream?.dispose()
  }
}

/** Days the summary section shows, newest last, ending at the window the Host serves. */
export const DAILY_SECTION_DAYS = 7

/**
 * The trailing slice of the served window the section lists.
 * @param view - the latest served view.
 * @returns its last {@link DAILY_SECTION_DAYS} days.
 */
export function recentDays(view: TokenUsageDailyView): readonly TokenUsageDailyView['days'][number][] {
  return view.days.slice(-DAILY_SECTION_DAYS)
}
