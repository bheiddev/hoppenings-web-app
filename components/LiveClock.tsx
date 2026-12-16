'use client'

import { useEffect, useState } from 'react'
import { Colors } from '@/lib/colors'

function formatParts(d: Date) {
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase()
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase()
  const hours = d.getHours()
  const minutes = String(d.getMinutes()).padStart(2, '0')
  const seconds = String(d.getSeconds()).padStart(2, '0')
  const ampm = hours >= 12 ? 'PM' : 'AM'
  const h = hours % 12 || 12
  return { weekday, date, h: String(h), minutes, seconds, ampm }
}

export function LiveClock() {
  const [tick, setTick] = useState<ReturnType<typeof formatParts> | null>(null)

  useEffect(() => {
    setTick(formatParts(new Date()))
    const id = setInterval(() => setTick(formatParts(new Date())), 1000)
    return () => clearInterval(id)
  }, [])

  return (
    <div
      className="hop-home-fade hop-home-delay-2 my-8 sm:my-10 w-full"
      aria-label="Current date and time"
    >
      {/* Full-width rule */}
      <div className="w-full h-px mb-5" style={{ backgroundColor: `${Colors.accent}40` }} />

      <div className="flex items-end justify-between gap-4 w-full">
        {/* Left: weekday + date */}
        <div className="flex flex-col gap-1">
          <span
            className="text-[10px] sm:text-[11px] font-semibold tracking-[0.3em] uppercase"
            style={{ color: `${Colors.accent}90`, fontFamily: 'var(--font-be-vietnam-pro)' }}
          >
            {tick ? tick.weekday : '\u00A0'}
          </span>
          <span
            className="text-sm sm:text-base font-bold tracking-[0.18em] uppercase"
            style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
          >
            {tick ? tick.date : '\u00A0'}
          </span>
        </div>

        {/* Right: live clock */}
        <div
          className="flex items-baseline gap-1 tabular-nums"
          style={{ fontFamily: 'var(--font-be-vietnam-pro)' }}
        >
          {/* Pulsing live dot */}
          <span
            className="hop-clock-dot mr-2 h-[7px] w-[7px] rounded-full self-center flex-shrink-0"
            style={{ backgroundColor: Colors.accent }}
          />
          <span
            className="text-3xl sm:text-4xl font-bold tracking-tight"
            style={{ color: Colors.textOnDark }}
          >
            {tick ? `${tick.h}:${tick.minutes}` : '\u00A0\u00A0\u00A0\u00A0\u00A0'}
          </span>
          <span
            className="text-lg sm:text-xl font-semibold"
            style={{ color: `${Colors.textOnDark}60` }}
          >
            {tick ? `:${tick.seconds}` : ''}
          </span>
          <span
            className="text-xs sm:text-sm font-semibold tracking-widest ml-1 self-end mb-[3px]"
            style={{ color: `${Colors.accent}cc`, fontFamily: 'var(--font-be-vietnam-pro)' }}
          >
            {tick ? tick.ampm : ''}
          </span>
        </div>
      </div>

      {/* Full-width rule */}
      <div className="w-full h-px mt-5" style={{ backgroundColor: `${Colors.accent}40` }} />
    </div>
  )
}
