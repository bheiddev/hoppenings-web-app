import { BeerGlassLoader } from '@/components/BeerGlassLoader'
import { Colors } from '@/lib/colors'

export default function CityLoading() {
  return (
    <div
      className="flex min-h-screen w-full flex-col items-center justify-center gap-6"
      role="status"
      aria-live="polite"
      aria-label="Loading region"
      style={{ backgroundColor: Colors.primaryDark }}
    >
      <BeerGlassLoader label="Loading…" />
    </div>
  )
}
