'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

export type StaffNavBrandData = {
  name: string | null
  logoOnDarkUrl: string | null
}

type StaffNavBrandContextValue = StaffNavBrandData & {
  setStaffNavBrand: (next: StaffNavBrandData | null) => void
}

const EMPTY: StaffNavBrandData = { name: null, logoOnDarkUrl: null }

const StaffNavBrandContext = createContext<StaffNavBrandContextValue>({
  ...EMPTY,
  setStaffNavBrand: () => {},
})

export function StaffNavBrandProvider({ children }: { children: ReactNode }) {
  const [brand, setBrand] = useState<StaffNavBrandData>(EMPTY)

  const setStaffNavBrand = useCallback((next: StaffNavBrandData | null) => {
    setBrand(next ?? EMPTY)
  }, [])

  const value = useMemo(
    () => ({
      name: brand.name,
      logoOnDarkUrl: brand.logoOnDarkUrl,
      setStaffNavBrand,
    }),
    [brand.logoOnDarkUrl, brand.name, setStaffNavBrand],
  )

  return (
    <StaffNavBrandContext.Provider value={value}>{children}</StaffNavBrandContext.Provider>
  )
}

export function useStaffNavBrand(): StaffNavBrandContextValue {
  return useContext(StaffNavBrandContext)
}

/** Sync brewery name + dark logo into the site header while this tree is mounted. */
export function useSyncStaffNavBrand(data: StaffNavBrandData) {
  const { setStaffNavBrand } = useStaffNavBrand()

  useEffect(() => {
    setStaffNavBrand({
      name: data.name?.trim() || null,
      logoOnDarkUrl: data.logoOnDarkUrl?.trim() || null,
    })
    return () => setStaffNavBrand(null)
  }, [data.logoOnDarkUrl, data.name, setStaffNavBrand])
}
