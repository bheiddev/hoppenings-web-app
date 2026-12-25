import { existsSync } from 'fs'
import Anthropic from '@anthropic-ai/sdk'
import type { SourceConfig, SourceResult, LogFn } from '@/lib/crawlerTypes'

// Hosted chromium binary for serverless environments.
// Override via CHROMIUM_PACK_URL env var if you self-host the tar.
const CHROMIUM_PACK_URL =
  process.env.CHROMIUM_PACK_URL ??
  'https://github.com/Sparticuz/chromium/releases/download/v147.0.0/chromium-v147.0.0-pack.tar'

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

  let html = ''
  try {
    const page = await browser.newPage()
    // Suppress image/font requests to speed up render
    await page.route('**/*.{png,jpg,jpeg,gif,webp,svg,woff,woff2,ttf,eot}', r => r.abort())

    log(`Navigating to ${pageUrl}…`)
    let usedUrl = pageUrl
    const response = await page.goto(pageUrl, { waitUntil: 'networkidle', timeout: 30_000 })
    const status = response?.status() ?? 0
    if (status === 404 || status === 403) {
      // Fall back to site root — the specific events page may have moved or be blocked
      const origin = new URL(pageUrl).origin
      log(`  ${status} on events page — falling back to ${origin}`, 'muted')
      usedUrl = origin
      await page.goto(origin, { waitUntil: 'networkidle', timeout: 30_000 })
    } else {
      log(`  HTTP ${status}`, 'muted')
    }

    // Extra wait for calendar API calls that fire after the initial page load
    await page.waitForTimeout(4_000)
    void usedUrl

    if (waitForSelector) {
      try {
        await page.waitForSelector(waitForSelector, { timeout: 5_000 })
      } catch { /* selector may not appear — continue anyway */ }
    }

    html = await page.content()
    log(`  got ${html.length.toLocaleString()} chars rendered HTML`, 'muted')
  } finally {
    await browser.close()
  }

  // Strip styles and scripts before sending to Claude
  const stripped = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')

  // Focus on the event-rich region of the page
  const keywords = ['event', 'calendar', 'upcoming', 'schedule', 'live music', 'trivia', 'bingo']
  let snippet = stripped
  for (const kw of keywords) {
    const idx = stripped.toLowerCase().indexOf(kw)
    if (idx !== -1) {
      snippet = stripped.slice(Math.max(0, idx - 500), idx + 40_000)
      break
    }
  }

  log(`Sending ${snippet.length.toLocaleString()} chars to Claude…`, 'muted')

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 4000,
    messages: [{
      role: 'user',
      content:
        `The following is rendered HTML from a brewery's events/calendar page: ${pageUrl}\n` +
        `Today's date is ${today}. Extract all upcoming events on or after today.\n\n` +
        `The page may group events under month headings (e.g. "DECEMBER 2026"). Use those headings to determine the year.\n\n` +
        `For each event return a JSON object:\n` +
        `  title: string — performer name or event title. Prefix musician/band names with "Live Music: " (e.g. "Live Music: Shark 2.0"). Leave themed nights, trivia, etc. as-is.\n` +
        `  date: "YYYY-MM-DD" — full date\n` +
        `  start_time: "HH:MM:SS" or null — convert to 24-hour format\n` +
        `  end_time: null\n` +
        `  cost: 0\n` +
        `  description: null\n\n` +
        `Return a raw JSON array only — no markdown, no explanation. If no upcoming events, return [].\n\n` +
        `HTML:\n${snippet}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '[]'
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()

  let events: unknown[] = []
  try {
    const parsed = JSON.parse(cleaned)
    events = Array.isArray(parsed) ? parsed : []
  } catch {
    log(`Claude parse failed: ${raw.slice(0, 200)}`, 'error')
    return { events: [], trucks: [] }
  }

  const upcoming = (events as Array<{ date?: string }>).filter(e =>
    typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.date >= today
  )

  log(`  found ${upcoming.length} upcoming event(s)`, upcoming.length > 0 ? 'success' : 'muted')
  return { events: upcoming as never, trucks: [] }
}
