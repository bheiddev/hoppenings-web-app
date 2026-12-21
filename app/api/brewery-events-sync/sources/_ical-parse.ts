/** Shared iCal parsing utilities used by ical.ts and google-calendar.ts */

export type RawVEvent = { summary: string; dtstart: string; dtend: string }

/** Parse VEVENT blocks out of an iCal string. */
export function parseIcal(ics: string): RawVEvent[] {
  const events: RawVEvent[] = []
  for (const block of ics.split('BEGIN:VEVENT').slice(1)) {
    const get = (key: string) => {
      const unfolded = block.replace(/\r?\n[ \t]/g, '')
      const m = unfolded.match(new RegExp(`${key}(?:;[^:]*)?:([^\r\n]+)`))
      return m ? m[1].trim() : ''
    }
    const summary = get('SUMMARY')
    const dtstart = get('DTSTART')
    const dtend = get('DTEND')
    if (dtstart) events.push({ summary, dtstart, dtend })
  }
  return events
}

/**
 * Convert iCal datetime to YYYY-MM-DD and HH:MM:SS in Eastern Time.
 * Handles UTC (Z suffix) and floating/all-day formats.
 */
export function parseDt(raw: string): { date: string; time: string } | null {
  const allDay = raw.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (allDay) return { date: `${allDay[1]}-${allDay[2]}-${allDay[3]}`, time: '00:00:00' }

  const dt = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/)
  if (!dt) return null

  const isUtc = dt[7] === 'Z'
  const isoStr = `${dt[1]}-${dt[2]}-${dt[3]}T${dt[4]}:${dt[5]}:${dt[6]}${isUtc ? 'Z' : ''}`
  const d = new Date(isoStr)
  if (isNaN(d.getTime())) return null

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '00'
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}:${get('second')}`,
  }
}
