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

  const VIEWPORT_W = 1400
  const VIEWPORT_H = 900
  const MAX_TILES = 8   // cap at 8 tiles (~7200px page height) to limit Vision tokens

  const screenshots: string[] = []
  try {
    const page = await browser.newPage()
    await page.setViewportSize({ width: VIEWPORT_W, height: VIEWPORT_H })

    log(`Navigating to ${pageUrl}…`)
    try {
      // Use 'load' not 'networkidle' — some sites poll continuously and never reach idle
      const response = await page.goto(pageUrl, { waitUntil: 'load', timeout: 30_000 })
      log(`  HTTP ${response?.status() ?? '?'}`, 'muted')
    } catch (err) {
      const origin = new URL(pageUrl).origin
      log(`  ${String(err).split('\n')[0]} — falling back to ${origin}`, 'muted')
      await page.goto(origin, { waitUntil: 'load', timeout: 30_000 })
    }

    // Wait for JS-rendered content (calendars, event widgets) to finish
    await page.waitForTimeout(4_000)

    if (waitForSelector) {
      try {
        await page.waitForSelector(waitForSelector, { timeout: 5_000 })
      } catch { /* selector may not appear — continue anyway */ }
    }

    // Click "More Events" pagination to load all event pages before tiling
    let moreClicks = 0
    for (let i = 0; i < 5; i++) {
      try {
        const moreLink = page.getByRole('link', { name: /more events/i }).first()
        if (!await moreLink.isVisible()) break
        await moreLink.click()
        await page.waitForTimeout(2_000)
        moreClicks++
        log(`  Clicked "More Events" (${moreClicks})`, 'muted')
      } catch { break }
    }

    if (moreClicks > 0) await page.waitForTimeout(500)

    // Tile the full page — scroll in viewport-height increments and shoot each strip.
    // Skip tile 0 (y=0) — it's always the nav/hero, never events content.
    const pageHeight: number = await page.evaluate(() => document.body.scrollHeight)
    const tileCount = Math.min(MAX_TILES, Math.ceil(pageHeight / VIEWPORT_H))
    log(`  Page height: ${pageHeight}px → ${tileCount} tile(s) (skipping tile 0)`, 'muted')

    for (let tile = 1; tile < tileCount; tile++) {
      const scrollY = tile * VIEWPORT_H
      await page.evaluate((y) => window.scrollTo(0, y), scrollY)
      await page.waitForTimeout(200)
      const buf = await page.screenshot({ type: 'jpeg', quality: 85 })
      screenshots.push(buf.toString('base64'))
      log(`  Tile ${tile}: y=${scrollY}px · ${Math.round(buf.length / 1024)} KB`, 'muted')
    }

    // If the page was shorter than one viewport, grab it at y=0
    if (tileCount <= 1) {
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.waitForTimeout(200)
      const buf = await page.screenshot({ type: 'jpeg', quality: 85 })
      screenshots.push(buf.toString('base64'))
      log(`  Tile 1 (short page): ${Math.round(buf.length / 1024)} KB`, 'muted')
    }

  } finally {
    await browser.close()
  }

  log(`Sending ${screenshots.length} screenshot(s) to Claude Vision (claude-haiku-4-5)…`, 'muted')
  log('  Vision instructions: extract exact titles as shown, date YYYY-MM-DD, 24h start_time, today=' + today, 'muted')

  const visionPrompt =
    `These are ${screenshots.length} sequential tile screenshot(s) of a brewery's events page: ${pageUrl}\n` +
    `The tiles are taken by scrolling down the page in order — treat them as one continuous page.\n` +
    `Today's date is ${today}. Extract all upcoming events on or after today from all tiles.\n\n` +
    `The page may group events under month headings (e.g. "DECEMBER 2026"). Use those headings to determine the year.\n\n` +
    `For each event return a JSON object:\n` +
    `  title: string — exact event title as shown on the page, no changes\n` +
    `  date: "YYYY-MM-DD" — full date\n` +
    `  start_time: "HH:MM:SS" or null — convert to 24-hour format\n` +
    `  end_time: null\n` +
    `  cost: 0\n` +
    `  description: null\n\n` +
    `De-duplicate: if the same event appears in multiple tiles, include it only once.\n` +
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
