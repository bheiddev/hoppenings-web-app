'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  APIProvider,
  InfoWindow,
  Map,
  Marker,
  useApiIsLoaded,
} from '@vis.gl/react-google-maps'
import { Colors } from '@/lib/colors'

export type RegionPin = {
  slug: string
  name: string
  lat: number
  lng: number
}

// Geographic center of the continental US
const US_CENTER = { lat: 39.5, lng: -98.35 }

// Dark map style to match the app's maroon/charcoal aesthetic
const MAP_STYLES: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#241515' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#241515' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8d7b6b' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#5D2525' }] },
  { featureType: 'administrative.locality', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.province', elementType: 'labels.text.fill', stylers: [{ color: '#8d7b6b' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#17263c' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#515c6d' }] },
]

function buildPinIcon(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="28" viewBox="0 0 16 22" fill="none">
    <path fill="${Colors.accent}" d="M7.99989 0.5C3.85835 0.5 0.5 3.98812 0.5 8.2897C0.5 13.4039 5.62899 19.3371 7.40417 21.2379C7.73022 21.5874 8.26978 21.5874 8.59583 21.2379C10.3708 19.3381 15.5 13.4039 15.5 8.2897C15.5 3.98812 12.1414 0.5 7.99989 0.5ZM7.99989 11.7518C6.15931 11.7518 4.66661 10.2014 4.66661 8.2897C4.66661 6.37799 6.15931 4.82761 7.99989 4.82761C9.84048 4.82761 11.3332 6.37799 11.3332 8.2897C11.3332 10.2025 9.84048 11.7518 7.99989 11.7518Z"/>
  </svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function RegionMapInner({ pins }: { pins: RegionPin[] }) {
  const apiIsLoaded = useApiIsLoaded()
  const router = useRouter()
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null)

  const pinIcon = useMemo((): google.maps.Icon | undefined => {
    if (!apiIsLoaded) return undefined
    return {
      url: buildPinIcon(),
      scaledSize: new google.maps.Size(20, 28),
      anchor: new google.maps.Point(10, 28),
    }
  }, [apiIsLoaded])

  const selected = pins.find((p) => p.slug === selectedSlug) ?? null

  return (
    <Map
      defaultCenter={US_CENTER}
      defaultZoom={4}
      gestureHandling="none"
      disableDefaultUI
      styles={MAP_STYLES}
      style={{ width: '100%', height: '100%' }}
      onClick={() => setSelectedSlug(null)}
    >
      {pins.map((pin) => (
        <Marker
          key={pin.slug}
          position={{ lat: pin.lat, lng: pin.lng }}
          icon={pinIcon}
          title={pin.name}
          onClick={() => setSelectedSlug(pin.slug === selectedSlug ? null : pin.slug)}
        />
      ))}
      {selected ? (
        <InfoWindow
          position={{ lat: selected.lat, lng: selected.lng }}
          onCloseClick={() => setSelectedSlug(null)}
          maxWidth={200}
        >
          <div style={{ fontFamily: 'var(--font-be-vietnam-pro)', padding: '2px 2px 4px' }}>
            <p
              style={{
                margin: 0,
                fontFamily: 'var(--font-fjalla-one)',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: Colors.textPrimary,
                fontSize: 15,
              }}
            >
              {selected.name}
            </p>
            <button
              onClick={() => router.push(`/${selected.slug}`)}
              style={{
                display: 'inline-block',
                marginTop: 8,
                padding: '4px 12px',
                background: Colors.primary,
                color: '#fff',
                border: 'none',
                borderRadius: 4,
                fontSize: 11,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.12em',
                cursor: 'pointer',
                fontFamily: 'var(--font-be-vietnam-pro)',
              }}
            >
              Explore →
            </button>
          </div>
        </InfoWindow>
      ) : null}
    </Map>
  )
}

export function RegionMapClient({
  pins,
  className = 'h-[280px] w-full lg:h-full',
}: {
  pins: RegionPin[]
  /** Tailwind classes for the map container. */
  className?: string
}) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
  if (!apiKey || pins.length === 0) return null

  return (
    <APIProvider apiKey={apiKey}>
      <div className={className} style={{ minHeight: 200 }}>
        <RegionMapInner pins={pins} />
      </div>
    </APIProvider>
  )
}
