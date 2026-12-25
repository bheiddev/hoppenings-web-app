/** Shared types for the unified brewery event crawler system. */

/** Progress/result events streamed over SSE from the unified route. */
export type SyncEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'event_added'; title: string; date: string }
  | { type: 'event_skipped'; title: string; date: string; reason: string }
  | { type: 'truck_added'; name: string; date: string }
  | { type: 'truck_skipped'; name: string; date: string; reason: string }
  | { type: 'done'; eventsAdded: number; trucksAdded: number; skipped: number }
  | { type: 'error'; message: string }

/** A parsed event ready to insert into events_base. */
export type ParsedEvent = {
  title: string
  date: string         // YYYY-MM-DD
  start_time: string | null
  end_time: string | null
  description: string | null
  cost?: number
}

/** A parsed food truck ready to insert into food_trucks. */
export type ParsedTruck = {
  name: string
  date: string         // YYYY-MM-DD
}

/** What a source adapter produces. */
export type SourceResult = {
  events: ParsedEvent[]
  trucks: ParsedTruck[]
}

/** Progress log callback passed to source adapters. */
export type LogFn = (text: string, level?: 'normal' | 'muted' | 'success' | 'error') => void

// ---------------------------------------------------------------------------
// Source configuration union — one entry per crawler type.
// Add a new variant here when supporting a new site platform.
// ---------------------------------------------------------------------------

export type SourceConfig =
  | {
      type: 'ical'
      /** URL of the page that embeds the calendars (used to discover iCal feed URLs). */
      pageUrl: string
      /** 0-based index of which calendar iframe to use on that page. */
      calendarIndex: number
    }
  | {
      type: 'elfsight'
      /** Elfsight widget UUID (from the widget embed code). */
      widgetId: string
      /** The brewery events page URL — passed as the page referrer to Elfsight's boot API. */
      pageUrl: string
    }
  | {
      type: 'wix-ssr'
      /** URL of the Wix event list page whose SSR HTML contains the events JSON. */
      pageUrl: string
    }
  | {
      type: 'tribe'
      /** URL of the WordPress events page (Tribe Events Calendar plugin). */
      pageUrl: string
    }
  | {
      type: 'html-page'
      /** URL of the manually-maintained events/schedule page (e.g. Shopify /pages/live-music). */
      pageUrl: string
    }
  | {
      type: 'google-calendar'
      /** Public Google Calendar IDs to fetch (each has a /public/basic.ics feed). */
      calendarIds: string[]
    }
  | {
      type: 'squarespace'
      /** Base URL of the Squarespace site (e.g. https://www.example.com). */
      siteBase: string
      /** Squarespace collection ID for the events collection. */
      collectionId: string
      /** URL of the page to scrape the crumb token from. */
      crumbPage: string
      /** Location prefix hint for filtering (e.g. 'Lincoln Center'). */
      locationHint?: string
      /** Whether to also sync food trucks from this feed. Default false. */
      foodTrucks?: boolean
      /** IANA timezone for timestamp conversion. Default: America/Denver. */
      timeZone?: string
    }
  | {
      type: 'tribe-rss'
      /** Base URL of the WordPress site (e.g. https://www.example.com). The RSS feed
       *  is fetched from {siteBase}/feed/?post_type=tribe_events. Useful for Tribe Events
       *  sites behind Cloudflare that block the JSON API and HTML scraping. */
      siteBase: string
      /** Optional WordPress venue slug to scope the feed to one location.
       *  Appended as &venue={venueSlug} — useful for multi-location sites. */
      venueSlug?: string
    }
  | {
      type: 'popmenu'
      /** Base URL of the PopMenu-powered site (e.g. https://coloradosprings.voodoobrewery.com). */
      siteBase: string
      /** CustomPageSection ID for the events widget (found via network inspection). */
      sectionId: number
      /** PopMenu persisted-query operation ID (e.g. "PopmenuClient/abc123…"). */
      operationId: string
    }
  | {
      type: 'wix-events-sitemap'
      /** Base URL of the Wix site (e.g. https://www.losttavernbrewing.com). */
      siteBase: string
    }
  | {
      type: 'playwright-render'
      /** URL of the events/calendar page to render with a headless browser. */
      pageUrl: string
      /** Optional CSS selector to wait for after networkidle (e.g. ".event-title"). */
      waitForSelector?: string
    }
