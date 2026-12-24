// @vitest-environment jsdom
/** Daily-usage summary section: availability, disclosure, and rendered rows. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { TokenUsageDailyView } from '@deepseek-ai/dsh-token-usage-daily/types'
import { DailyUsageSection } from '../src/client/DailyUsageSection.tsx'
import { zh } from '../src/client/locales.ts'

const t = makeTranslate(zh)

const VIEW: TokenUsageDailyView = {
  timezone: 'UTC',
  days: [
    { date: '2026-12-23', uncachedInputTokens: 1_000, outputTokens: 200, cacheReadTokens: 50, cacheWriteTokens: 0 },
    { date: '2026-12-24', uncachedInputTokens: 2_500, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 25 },
  ],
}

afterEach(cleanup)

describe('DailyUsageSection', () => {
  it('renders nothing before the first view frame', () => {
    const { container } = render(createElement(DailyUsageSection, { view: null, t }))
    expect(container.innerHTML).toBe('')
  })

  it('shows today collapsed and expands to the recent rows', () => {
    render(createElement(DailyUsageSection, { view: VIEW, t }))
    expect(screen.getByRole('button', { name: /每日用量/ }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('今日 2.8K')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /每日用量/ }))
    const table = screen.getByRole('table')
    expect(table.textContent).toContain('2026-12-23')
    expect(table.textContent).toContain('2026-12-24')
    expect(screen.getByRole('button', { name: /每日用量/ }).getAttribute('aria-expanded')).toBe('true')
  })

  it('lists at most the recent slice the section declares', () => {
    const long: TokenUsageDailyView = { timezone: 'UTC', days: Array.from({ length: 30 }, (_, index) => ({ date: `2026-12-${String(index + 1).padStart(2, '0')}`, uncachedInputTokens: index, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })) }
    render(createElement(DailyUsageSection, { view: long, t }))
    fireEvent.click(screen.getByRole('button', { name: /每日用量/ }))
    expect(screen.getAllByRole('row')).toHaveLength(8)
  })

  it('labels the grouping timezone', () => {
    render(createElement(DailyUsageSection, { view: VIEW, t }))
    expect(screen.getByText('按 UTC 时区分组')).toBeTruthy()
  })
})
