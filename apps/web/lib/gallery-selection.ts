'use client'

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'

export function useSelection<T>(
  items: readonly T[],
  idOf: (item: T) => string,
): readonly [string, Dispatch<SetStateAction<string>>] {
  const fallback = items[0] ? idOf(items[0]) : ''
  const [selected, setSelected] = useState(fallback)
  useEffect(() => {
    if (!items.some((item) => idOf(item) === selected)) setSelected(fallback)
  }, [items, selected, idOf, fallback])
  return [selected, setSelected] as const
}
