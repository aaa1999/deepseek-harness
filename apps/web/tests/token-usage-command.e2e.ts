// Keyless assembled-browser coverage for the /token-usage command over the
// shipped Web bundles: one directly appended usage settlement feeds the
// cross-session rollup, and the command row renders the deterministic UTC
// day table without a model turn.
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { createAssistantMessage, type TokenUsage } from '@deepseek-ai/dsh-llm'
import {
  captureStableAria, compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, pinBrowserClock, pinHostClock, saveFailureShot } from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('./snapshots/token-usage-command', import.meta.url))
const COMMAND_EXPECTED = join(SNAPSHOT_DIR, 'command.expected.md')
const OVERLAY = fileURLToPath(new URL('./token-usage-command.overlay.yml', import.meta.url))
const MODE = webSnapshotMode()

/** Usage one fixture assistant settlement reports. */
const USAGE: TokenUsage = {
  inputTokens: 1_200,
  outputTokens: 240,
  cacheReadTokens: 3_600,
  cacheWriteTokens: 400,
}

describe('web e2e: /token-usage daily table', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  let clock: ReturnType<typeof pinHostClock>

  beforeAll(async () => {
    clock = pinHostClock()
    scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    await pinBrowserClock(page)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
    const agent = scaffold.ctx.agents.list()[0]
    if (agent === undefined) throw new Error('connected workspace did not create an Agent')
    agent.session.append('turn/start', { turn: 1 })
    agent.session.append('assistant/message', {
      turn: 1,
      step: 1,
      message: createAssistantMessage({
        content: [{ type: 'text', text: 'Ready.' }],
        source: { provider: 'fixture', model: 'fixture' },
      }),
      stream: [],
      usage: USAGE,
    }, { surfaceOp: 'append' })
    agent.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    // The rollup upserts asynchronously; the command reads the committed row.
    for (let attempt = 0; attempt < 200; attempt++) {
      if (scaffold.ctx.tokenUsageDaily.recent(1).days[0]?.uncachedInputTokens === USAGE.inputTokens) break
      await new Promise((resolve) => { setTimeout(resolve, 50) })
      if (attempt === 199) throw new Error('the daily-usage rollup did not commit the appended usage')
    }
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    clock?.mockRestore()
    await scaffold?.close()
  })

  it('renders the daily usage table as a command row', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-token-usage-command'))
    const input = page.locator('[data-composer-input]').first()
    await input.waitFor({ timeout: 10_000 })
    await input.fill('/token-usage 1')
    await input.press('Enter')
    const row = page.getByText('Daily token usage over the last 1 day (UTC):')
    await row.waitFor({ timeout: 10_000 })
    // The command settles as one plain-text table row: the pinned fixture day,
    // the four disjoint buckets, and their sum.
    const transcript = page.locator('[class*="centerCol"]')
    await expect.poll(() => transcript.innerText(), { timeout: 10_000 })
      .toMatch(/2026-01-15\s+1,200\s+3,600\s+400\s+240\s+5,440/)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
    const snapshot = await captureStableAria(page, '[class*="centerCol"]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(COMMAND_EXPECTED, snapshot, MODE)
  }, 60_000)
})
