/** Cross-session daily-usage summary shown above the per-session Statistics table. */

import { useState, type ReactElement } from 'react'
import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TokenUsageDailyDay, TokenUsageDailyView } from '@deepseek-ai/dsh-token-usage-daily/types'
import { recentDays } from './daily-usage.ts'
import { formatTokens, formatTokensShort } from './stats-format.ts'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './stats.module.css'

/** Props of {@link DailyUsageSection}. */
export interface DailyUsageSectionProps {
  /** The latest served daily-usage view; the section renders nothing while it is absent. */
  readonly view: TokenUsageDailyView | null
  /** The bound `stats` locale seat. */
  readonly t: PropsLocale<'stats'>['t']
}

/** Total of one day's four disjoint buckets. */
const totalOf = (day: TokenUsageDailyDay): number =>
  day.uncachedInputTokens + day.outputTokens + day.cacheReadTokens + day.cacheWriteTokens

/**
 * The cross-session daily summary: today's total on a disclosure that expands
 * to the recent daily rows. It sits above the table, so it never takes part in
 * the table's paging gestures.
 * @param props - the served view and the locale seat.
 * @returns the summary section, or nothing before the first frame.
 */
export function DailyUsageSection(props: DailyUsageSectionProps): ReactElement | null {
  const { view, t } = props
  const [open, setOpen] = useState(false)
  if (view === null) return null
  const days = recentDays(view)
  const today = days.at(-1)
  return (
    <section className={css.daily} aria-label={t('daily.title')}>
      <button
        type="button"
        className={css.dailyToggle}
        aria-expanded={open}
        onClick={() => { setOpen(current => !current) }}
      >
        <span className={css.dailyTitle}>{t('daily.title')}</span>
        {today === undefined ? null : (
          <span
            className={css.dailyToday}
            title={t('daily.today.title', { total: formatTokens(totalOf(today)) })}
          >
            {t('daily.today', { total: formatTokensShort(totalOf(today)) })}
          </span>
        )}
        <IconChevronDownOutlineRegular size={12} />
      </button>
      {open ? (
        <table className={css.dailyTable} aria-label={t('daily.title')}>
          <thead>
            <tr>
              <th className={css.dailyThLeft}>{t('daily.date')}</th>
              <th className={css.dailyTh}>{t('daily.input')}</th>
              <th className={css.dailyTh}>{t('daily.cacheRead')}</th>
              <th className={css.dailyTh}>{t('daily.cacheWrite')}</th>
              <th className={css.dailyTh}>{t('daily.output')}</th>
              <th className={css.dailyTh}>{t('daily.total')}</th>
            </tr>
          </thead>
          <tbody>
            {days.map(day => (
              <tr key={day.date}>
                <td className={css.dailyTdLeft}>{day.date}</td>
                <td className={css.dailyTd} title={formatTokens(day.uncachedInputTokens)}>{formatTokensShort(day.uncachedInputTokens)}</td>
                <td className={css.dailyTd} title={formatTokens(day.cacheReadTokens)}>{formatTokensShort(day.cacheReadTokens)}</td>
                <td className={css.dailyTd} title={formatTokens(day.cacheWriteTokens)}>{formatTokensShort(day.cacheWriteTokens)}</td>
                <td className={css.dailyTd} title={formatTokens(day.outputTokens)}>{formatTokensShort(day.outputTokens)}</td>
                <td className={css.dailyTd} title={formatTokens(totalOf(day))}>{formatTokensShort(totalOf(day))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <div className={css.dailyTimezone}>{t('daily.timezone', { timezone: view.timezone })}</div>
    </section>
  )
}
