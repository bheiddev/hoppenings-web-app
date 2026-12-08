import { BetaAnalyticsDataClient } from '@google-analytics/data'

export type BreakdownRow = {
  value: string
  activeUsers: number
  eventCount: number
}

export type MobileAnalyticsSummary = {
  rangeLabel: string
  dau: number
  wau: number
  mau: number
  appOpens: number
  eventCount: number
  sessions: number
  engagedSessions: number
  engagementRate: number
  averageSessionDuration: number
  bounceRate: number
  sessionsPerUser: number
  eventsPerSession: number
  events: BreakdownRow[]
  cities: BreakdownRow[]
  dates: BreakdownRow[]
}

export type MobileAnalyticsResult =
  | { ok: true; data: MobileAnalyticsSummary }
  | { ok: false; error: string }

type Ga4Client = BetaAnalyticsDataClient

const DATE_RANGES = [{ startDate: '7daysAgo', endDate: 'today' }] as const

function getGa4Credentials():
  | { error: string }
  | { propertyId: string; clientEmail: string; privateKey: string; projectId: string } {
  const propertyId = process.env.GA4_PROPERTY_ID?.trim()
  const clientEmail = process.env.GA4_CLIENT_EMAIL?.trim()
  const privateKeyRaw = process.env.GA4_PRIVATE_KEY
  const projectId = process.env.GA4_PROJECT_ID?.trim() || 'hoppenings-ef48c'

  if (!propertyId || !clientEmail || !privateKeyRaw) {
    return {
      error:
        'GA4 is not configured. Set GA4_PROPERTY_ID, GA4_CLIENT_EMAIL, and GA4_PRIVATE_KEY in the server environment.',
    }
  }

  return {
    propertyId,
    clientEmail,
    privateKey: privateKeyRaw.replace(/\\n/g, '\n'),
    projectId,
  }
}

function createClient(creds: {
  projectId: string
  clientEmail: string
  privateKey: string
}): Ga4Client {
  return new BetaAnalyticsDataClient({
    projectId: creds.projectId,
    credentials: {
      client_email: creds.clientEmail,
      private_key: creds.privateKey,
    },
  })
}

function parseMetricNumber(raw: string | null | undefined): number {
  if (raw == null || raw === '') return 0
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

function metricAt(
  rows: { metricValues?: { value?: string | null }[] | null }[] | null | undefined,
  index: number
): number {
  return parseMetricNumber(rows?.[0]?.metricValues?.[index]?.value)
}

function mapBreakdownRows(
  rows: {
    dimensionValues?: { value?: string | null }[] | null
    metricValues?: { value?: string | null }[] | null
  }[] | null | undefined
): BreakdownRow[] {
  return (
    rows
      ?.map((row) => ({
        value: row.dimensionValues?.[0]?.value?.trim() || '(not set)',
        activeUsers: parseMetricNumber(row.metricValues?.[0]?.value),
        eventCount: parseMetricNumber(row.metricValues?.[1]?.value),
      }))
      .filter((r) => r.activeUsers > 0 || r.eventCount > 0) ?? []
  )
}

/**
 * Fetch last-7-day mobile app analytics from GA4 (Firebase Analytics property).
 * Server-only — uses a service account; never call from the browser.
 */
export async function getMobileAnalyticsSummary(): Promise<MobileAnalyticsResult> {
  const creds = getGa4Credentials()
  if ('error' in creds) return { ok: false, error: creds.error }

  const { propertyId, clientEmail, privateKey, projectId } = creds
  const client = createClient({ projectId, clientEmail, privateKey })
  const property = `properties/${propertyId}`
  const dateRanges = [...DATE_RANGES]

  try {
    // Rolling DAU/WAU/MAU must use a single-day range or GA4 sums across days.
    const rollingDay = [{ startDate: 'yesterday', endDate: 'yesterday' }]

    const [
      [rollingRes],
      [totalsRes],
      [sessionRes],
      [appOpenRes],
      [eventsRes],
      [citiesRes],
      [datesRes],
    ] = await Promise.all([
      client.runReport({
        property,
        dateRanges: rollingDay,
        metrics: [
          { name: 'active1DayUsers' },
          { name: 'active7DayUsers' },
          { name: 'active28DayUsers' },
        ],
      }),
      client.runReport({
        property,
        dateRanges,
        metrics: [{ name: 'eventCount' }],
      }),
      client.runReport({
        property,
        dateRanges,
        metrics: [
          { name: 'sessions' },
          { name: 'engagedSessions' },
          { name: 'engagementRate' },
          { name: 'averageSessionDuration' },
          { name: 'bounceRate' },
          { name: 'sessionsPerUser' },
          { name: 'eventsPerSession' },
        ],
      }),
      client.runReport({
        property,
        dateRanges: [{ startDate: '28daysAgo', endDate: 'today' }],
        dimensions: [{ name: 'eventName' }],
        metrics: [{ name: 'eventCount' }],
        dimensionFilter: {
          filter: {
            fieldName: 'eventName',
            stringFilter: { value: 'app_open', matchType: 'EXACT' },
          },
        },
      }),
      client.runReport({
        property,
        dateRanges,
        dimensions: [{ name: 'eventName' }],
        metrics: [{ name: 'activeUsers' }, { name: 'eventCount' }],
        orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
        limit: 25,
      }),
      client.runReport({
        property,
        dateRanges,
        dimensions: [{ name: 'city' }],
        metrics: [{ name: 'activeUsers' }, { name: 'eventCount' }],
        orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
        limit: 15,
      }),
      client.runReport({
        property,
        dateRanges,
        dimensions: [{ name: 'date' }],
        metrics: [{ name: 'activeUsers' }, { name: 'eventCount' }],
        orderBys: [{ dimension: { dimensionName: 'date' }, desc: false }],
        limit: 31,
      }),
    ])

    return {
      ok: true,
      data: {
        rangeLabel: 'Last 7 days',
        dau: metricAt(rollingRes.rows, 0),
        wau: metricAt(rollingRes.rows, 1),
        mau: metricAt(rollingRes.rows, 2),
        eventCount: metricAt(totalsRes.rows, 0),
        appOpens: metricAt(appOpenRes.rows, 0),
        sessions: metricAt(sessionRes.rows, 0),
        engagedSessions: metricAt(sessionRes.rows, 1),
        engagementRate: metricAt(sessionRes.rows, 2),
        averageSessionDuration: metricAt(sessionRes.rows, 3),
        bounceRate: metricAt(sessionRes.rows, 4),
        sessionsPerUser: metricAt(sessionRes.rows, 5),
        eventsPerSession: metricAt(sessionRes.rows, 6),
        events: mapBreakdownRows(eventsRes.rows),
        cities: mapBreakdownRows(citiesRes.rows),
        dates: mapBreakdownRows(datesRes.rows),
      },
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load GA4 analytics'
    return { ok: false, error: message }
  }
}

/** Engagement events shown on brewery-admin Mobile analytics (matches GA4 Events report). */
export const STAFF_BREWERY_GA4_EVENTS = [
  'brewery_detail_view',
  'button_click',
  'event_detail_view',
  'beer_release_view',
] as const

export type BreweryMobileAnalyticsSummary = {
  rangeLabel: string
  breweryName: string
  /** Total event count across STAFF_BREWERY_GA4_EVENTS for this brewery. */
  eventCount: number
  /** @deprecated Prefer eventCount — kept for older UI that said "button clicks". */
  buttonClicks: number
  users: number
  /** Breakdown by GA4 eventName (brewery_detail_view, button_click, …). */
  ga4Events: BreakdownRow[]
  /**
   * button_click → customEvent:button_name (UI control ids).
   * Do not use customEvent:event_name here — that is the event *title*, not a brewery.
   */
  buttonNames: BreakdownRow[]
  /** @deprecated Alias of buttonNames (older clients). */
  eventNames: BreakdownRow[]
  /** event_detail_view → customEvent:event_name (event titles people opened). */
  eventTitles: BreakdownRow[]
  /** beer_release_view → customEvent:beer_name (not "Beer Release"). */
  beerReleases: BreakdownRow[]
  dates: BreakdownRow[]
  matchedBreweryNames: string[]
  /** How brewery_name was matched (for admin transparency). */
  matchHint: string
}

export type BreweryMobileAnalyticsResult =
  | { ok: true; data: BreweryMobileAnalyticsSummary }
  | { ok: false; error: string }

type StringMatch = 'EXACT' | 'BEGINS_WITH' | 'CONTAINS'

type Ga4StringFilterExpr = {
  filter: {
    fieldName: string
    stringFilter: { value: string; matchType: StringMatch }
  }
}

type Ga4FilterExpr =
  | Ga4StringFilterExpr
  | { orGroup: { expressions: Ga4FilterExpr[] } }
  | { andGroup: { expressions: Ga4FilterExpr[] } }

function breweryNameFilterExpression(
  breweryDimension: string,
  breweryName: string,
  location?: string | null,
): { filter: Ga4FilterExpr; matchHint: string } {
  const name = breweryName.trim()
  const loc = location?.trim() || ''
  const expressions: Ga4StringFilterExpr[] = []

  // Urban Animal renamed away from "…-Downtown" / "…-Star Ranch" in the app UI, but
  // historical GA4 rows still use those brewery_name values — match the family with contains.
  if (/urban\s*animal/i.test(name)) {
    expressions.push({
      filter: {
        fieldName: breweryDimension,
        stringFilter: { value: 'Urban Animal', matchType: 'CONTAINS' },
      },
    })
    return {
      filter: { orGroup: { expressions } },
      matchHint: "brewery_name contains 'Urban Animal' (includes legacy Downtown / Star Ranch labels)",
    }
  }

  expressions.push({
    filter: {
      fieldName: breweryDimension,
      stringFilter: { value: name, matchType: 'EXACT' },
    },
  })
  expressions.push({
    filter: {
      fieldName: breweryDimension,
      stringFilter: { value: `${name}-`, matchType: 'BEGINS_WITH' },
    },
  })
  if (loc) {
    expressions.push({
      filter: {
        fieldName: breweryDimension,
        stringFilter: { value: `${name}-${loc}`, matchType: 'EXACT' },
      },
    })
    expressions.push({
      filter: {
        fieldName: breweryDimension,
        stringFilter: { value: `${name} - ${loc}`, matchType: 'EXACT' },
      },
    })
  }

  return {
    filter: { orGroup: { expressions } },
    matchHint: loc
      ? `brewery_name is '${name}' or starts with '${name}-' (incl. ${loc})`
      : `brewery_name is '${name}' or starts with '${name}-'`,
  }
}

function eventNameInFilter(eventNames: readonly string[]): Ga4FilterExpr {
  return {
    orGroup: {
      expressions: eventNames.map((value) => ({
        filter: {
          fieldName: 'eventName',
          stringFilter: { value, matchType: 'EXACT' as const },
        },
      })),
    },
  }
}

function exactEventFilter(eventName: string): Ga4FilterExpr {
  return {
    filter: {
      fieldName: 'eventName',
      stringFilter: { value: eventName, matchType: 'EXACT' },
    },
  }
}

async function runGa4ReportSafe(
  client: Ga4Client,
  // GA4 client request typing is loose across SDK versions.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  request: any,
): Promise<
  | {
      ok: true
      res: {
        rows?: {
          dimensionValues?: { value?: string | null }[] | null
          metricValues?: { value?: string | null }[] | null
        }[] | null
      }
    }
  | { ok: false; error: string }
> {
  try {
    const [res] = await client.runReport(request)
    return { ok: true, res }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'GA4 report failed',
    }
  }
}

/**
 * Brewery-scoped mobile analytics from Firebase GA4.
 *
 * Attribution is always `customEvent:brewery_name` (raw Supabase breweries.name).
 * Core totals/activity must not depend on optional params like button_name — those
 * may be unregistered in GA4 and would otherwise zero out the whole dashboard.
 */
export async function getBreweryMobileAnalyticsSummary(
  breweryName: string,
  opts?: { location?: string | null },
): Promise<BreweryMobileAnalyticsResult> {
  const name = breweryName.trim()
  if (!name) return { ok: false, error: 'Brewery name is required' }

  const creds = getGa4Credentials()
  if ('error' in creds) return { ok: false, error: creds.error }

  const { propertyId, clientEmail, privateKey, projectId } = creds
  const client = createClient({ projectId, clientEmail, privateKey })
  const property = `properties/${propertyId}`
  const dateRanges = [{ startDate: '28daysAgo', endDate: 'today' }]
  const breweryDimension = 'customEvent:brewery_name'

  const { filter: breweryNameFilter, matchHint } = breweryNameFilterExpression(
    breweryDimension,
    name,
    opts?.location,
  )

  const engagementAndBrewery = {
    andGroup: {
      expressions: [eventNameInFilter(STAFF_BREWERY_GA4_EVENTS), breweryNameFilter],
    },
  }

  const buttonClickAndBrewery = {
    andGroup: {
      expressions: [exactEventFilter('button_click'), breweryNameFilter],
    },
  }

  const eventDetailAndBrewery = {
    andGroup: {
      expressions: [exactEventFilter('event_detail_view'), breweryNameFilter],
    },
  }

  const beerReleaseViewAndBrewery = {
    andGroup: {
      expressions: [exactEventFilter('beer_release_view'), breweryNameFilter],
    },
  }

  const metricsUsersEvents = [
    { name: 'activeUsers' as const },
    { name: 'eventCount' as const },
  ]

  // Core reports only — these dimensions are known-good for this property.
  const [totalsOut, ga4EventsOut, datesOut, namesOut] = await Promise.all([
    runGa4ReportSafe(client, {
      property,
      dateRanges,
      metrics: [{ name: 'eventCount' }, { name: 'activeUsers' }],
      dimensionFilter: engagementAndBrewery,
    }),
    runGa4ReportSafe(client, {
      property,
      dateRanges,
      dimensions: [{ name: 'eventName' }],
      metrics: metricsUsersEvents,
      dimensionFilter: engagementAndBrewery,
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
      limit: 10,
    }),
    runGa4ReportSafe(client, {
      property,
      dateRanges,
      dimensions: [{ name: 'date' }],
      metrics: metricsUsersEvents,
      dimensionFilter: engagementAndBrewery,
      orderBys: [{ dimension: { dimensionName: 'date' }, desc: false }],
      limit: 40,
    }),
    runGa4ReportSafe(client, {
      property,
      dateRanges,
      dimensions: [{ name: breweryDimension }],
      metrics: metricsUsersEvents,
      dimensionFilter: engagementAndBrewery,
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
      limit: 15,
    }),
  ])

  if (!totalsOut.ok) {
    return { ok: false, error: totalsOut.error }
  }
  if (!ga4EventsOut.ok) {
    return { ok: false, error: ga4EventsOut.error }
  }

  // Optional breakdowns — skip quietly if the custom dimension isn't registered.
  const [buttonNameOut, eventTitleOut, beerReleaseOut] = await Promise.all([
    runGa4ReportSafe(client, {
      property,
      dateRanges,
      dimensions: [{ name: 'customEvent:button_name' }],
      metrics: metricsUsersEvents,
      dimensionFilter: buttonClickAndBrewery,
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
      limit: 25,
    }),
    runGa4ReportSafe(client, {
      property,
      dateRanges,
      dimensions: [{ name: 'customEvent:event_name' }],
      metrics: metricsUsersEvents,
      dimensionFilter: eventDetailAndBrewery,
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
      limit: 25,
    }),
    runGa4ReportSafe(client, {
      property,
      dateRanges,
      dimensions: [{ name: 'customEvent:beer_name' }],
      metrics: metricsUsersEvents,
      dimensionFilter: beerReleaseViewAndBrewery,
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
      limit: 25,
    }),
  ])

  const buttonNames = buttonNameOut.ok ? mapBreakdownRows(buttonNameOut.res.rows) : []
  const eventTitles = eventTitleOut.ok ? mapBreakdownRows(eventTitleOut.res.rows) : []
  const beerReleases = beerReleaseOut.ok ? mapBreakdownRows(beerReleaseOut.res.rows) : []
  const eventCount = metricAt(totalsOut.res.rows, 0)

  return {
    ok: true,
    data: {
      rangeLabel: 'Last 28 days',
      breweryName: name,
      eventCount,
      buttonClicks: eventCount,
      users: metricAt(totalsOut.res.rows, 1),
      ga4Events: mapBreakdownRows(ga4EventsOut.res.rows),
      buttonNames,
      eventNames: buttonNames,
      eventTitles,
      beerReleases,
      dates: datesOut.ok ? mapBreakdownRows(datesOut.res.rows) : [],
      matchedBreweryNames: namesOut.ok
        ? mapBreakdownRows(namesOut.res.rows).map((r) => r.value)
        : [],
      matchHint,
    },
  }
}
