import { existsSync } from 'fs'
import Anthropic from '@anthropic-ai/sdk'
import type { SourceConfig, SourceResult, LogFn } from '@/lib/crawlerTypes'

// Hosted chromium binary for serverless environments.
// Override via CHROMIUM_PACK_URL env var if you self-host the tar.
// Vercel runs on x64; ARM would need the arm64 variant.
const CHROMIUM_VERSION = '158.0.1'
const CHROMIUM_PACK_URL =
  process.env.CHROMIUM_PACK_URL ??
  `https://github.com/Sparticuz/chromium/releases/download/v${CHROMIUM_VERSION}/chromium-v${CHROMIUM_VERSION}-pack.x64.tar`

const LOCAL_CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
]

async function getLaunchOptions(): Promise<{
  args: string[]
  executablePath: string
  headless: true
}> {
  const isServerless = Boolean(process.env.AWS_LAMBDA_FUNCTION_VERSION || process.env.VERCEL)
  if (isServerless) {
    const chromium = (await import('@sparticuz/chromium-min')).default
    return {
      args: chromium.args,
      executablePath: await chromium.executablePath(CHROMIUM_PACK_URL),
      headless: true,
    }
  }
  // Local dev — find a system Chrome/Chromium
  const localExec = LOCAL_CHROME_PATHS.find(p => existsSync(p))
  if (!localExec) {
    throw new Error(
      'No local Chrome/Chromium found for headless rendering. ' +
      'Install Google Chrome at /Applications/Google Chrome.app or set CHROMIUM_PACK_URL to use the serverless binary.'
    )
  }
  return { args: [], executablePath: localExec, headless: true }
}

export async function fetchPlaywrightRender(
  config: Extract<SourceConfig, { type: 'playwright-render' }>,
  today: string,
  log: LogFn,
  anthropic: Anthropic,
): Promise<SourceResult> {
  const { pageUrl, waitForSelector } = config

  log('Launching headless browser…')
  const launchOptions = await getLaunchOptions()
  const { chromium: playwrightChromium } = await import('playwright-core')
  const browser = await playwrightChromium.launch(launchOptions)

  // Selectors to try scrolling to the events section before screenshotting.
  // widget-calendar intentionally excluded — on GoDaddy it hits the beer tap widget.
  const CALENDAR_SELECTORS = [
    '[class*="events-list"]',
    '[class*="event-list"]',
    '[id*="events"]',
    '[id*="calendar"]',
    '[data-testid*="calendar"]',
    '[data-testid*="events"]',
  ]

  let screenshots: string[] = []
  try {
    const page = await browser.newPage()
    // Set a wide viewport so calendar grids don't wrap
    await page.setViewportSize({ width: 1400, height: 900 })

    log(`Navigating to ${pageUrl}…`)
    try {
      // Use 'load' not 'networkidle' — GoDaddy sites poll continuously and never reach idle
      const response = await page.goto(pageUrl, { waitUntil: 'load', timeout: 30_000 })
      log(`  HTTP ${response?.status() ?? '?'}`, 'muted')
    } catch (err) {
      // page.goto throws on 4xx/5xx — fall back to the site root
      const origin = new URL(pageUrl).origin
      log(`  ${String(err).split('\n')[0]} — falling back to ${origin}`, 'muted')
      await page.goto(origin, { waitUntil: 'load', timeout: 30_000 })
    }

    // Extra wait for calendar/events JS to render after initial load
    await page.waitForTimeout(4_000)

    if (waitForSelector) {
      try {
        await page.waitForSelector(waitForSelector, { timeout: 5_000 })
      } catch { /* selector may not appear — continue anyway */ }
    }

    // Try named CSS selectors to scroll to the events section
    let scrolled = false
    for (const sel of CALENDAR_SELECTORS) {
      try {
        const el = page.locator(sel).first()
        if (await el.count() > 0) {
          await el.scrollIntoViewIfNeeded()
          log(`  Scrolled to "${sel}"`, 'muted')
          scrolled = true
          break
        }
      } catch { /* try next */ }
    }

    // Fall back: find any heading whose text contains "events" and scroll to it
    if (!scrolled) {
      try {
        const heading = page.getByRole('heading', { name: /events/i }).last()
        if (await heading.count() > 0) {
          await heading.scrollIntoViewIfNeeded()
          const text = await heading.textContent()
          log(`  Scrolled to heading "${text?.trim()}"`, 'muted')
          scrolled = true
        }
      } catch { /* ignore */ }
    }

    if (!scrolled) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      log('  No events heading found — scrolled to page bottom', 'muted')
    }

    await page.waitForTimeout(1_000)

    // Helper: scroll events heading to top of viewport then capture
    async function captureEventsViewport(): Promise<string> {
      try {
        const heading = page.getByRole('heading', { name: /events/i }).last()
        if (await heading.count() > 0) await heading.scrollIntoViewIfNeeded()
      } catch { /* ignore */ }
      await page.waitForTimeout(400)
      const buf = await page.screenshot({ type: 'jpeg', quality: 85 })
      return buf.toString('base64')
    }

    // First page
    screenshots.push(await captureEventsViewport())
    log(`  Screenshot 1: ${Math.round(Buffer.from(screenshots[0], 'base64').length / 1024)} KB`, 'muted')

    // Click "More Events" and capture each additional page
    for (let i = 0; i < 5; i++) {
      try {
        const moreLink = page.getByRole('link', { name: /more events/i }).first()
        if (!await moreLink.isVisible()) break
        await moreLink.click()
        await page.waitForTimeout(2_000)
        // Scroll to bottom to bring newly loaded events into view
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
        await page.waitForTimeout(400)
        const shot = await page.screenshot({ type: 'jpeg', quality: 85 })
        screenshots.push(shot.toString('base64'))
        log(`  Screenshot ${screenshots.length}: ${Math.round(shot.length / 1024)} KB (more events page ${i + 1})`, 'muted')
      } catch { break }
    }

  } finally {
    await browser.close()
  }

  log(`Sending ${screenshots.length} screenshot(s) to Claude Vision (claude-haiku-4-5)…`, 'muted')
  log('  Vision instructions: extract exact titles as shown, date YYYY-MM-DD, 24h start_time, today=' + today, 'muted')

  const visionPrompt =
    `These are ${screenshots.length} screenshot(s) of a brewery's events page: ${pageUrl}\n` +
    `Each screenshot may show a different portion of the event list (pagination). Combine all events across all screenshots.\n` +
    `Today's date is ${today}. Extract all upcoming events on or after today.\n\n` +
    `The page may group events under month headings (e.g. "DECEMBER 2026"). Use those headings to determine the year.\n\n` +
    `For each event return a JSON object:\n` +
    `  title: string — exact event title as shown on the page, no changes\n` +
    `  date: "YYYY-MM-DD" — full date\n` +
    `  start_time: "HH:MM:SS" or null — convert to 24-hour format\n` +
    `  end_time: null\n` +
    `  cost: 0\n` +
    `  description: null\n\n` +
    `De-duplicate: if the same event appears in multiple screenshots, include it only once.\n` +
    `Return a raw JSON array only — no markdown, no explanation. If no upcoming events, return [].`

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 4000,
    messages: [{
      role: 'user',
      content: [
        ...screenshots.map(data => ({
          type: 'image' as const,
          source: {
            type: 'base64' as const,
            media_type: 'image/jpeg' as const,
            data,
          },
        })),
        { type: 'text' as const, text: visionPrompt },
      ],
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '[]'
  log(`  Claude raw response: ${raw.slice(0, 500)}${raw.length > 500 ? '…' : ''}`, 'muted')
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()

  let events: unknown[] = []
  try {
    const parsed = JSON.parse(cleaned)
    events = Array.isArray(parsed) ? parsed : []
  } catch {
    log(`Claude parse failed: ${raw.slice(0, 300)}`, 'error')
    return { events: [], trucks: [] }
  }

  log(`  Parsed ${events.length} total event(s) from response (filtering to >= ${today})`, 'muted')
  const upcoming = (events as Array<{ date?: string }>).filter(e =>
    typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.date >= today
  )

  log(`  found ${upcoming.length} upcoming event(s)`, upcoming.length > 0 ? 'success' : 'muted')
  return { events: upcoming as never, trucks: [] }
}
