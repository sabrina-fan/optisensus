'use client'

import { useCallback, useEffect, useRef } from 'react'

export function useMountedRef() {
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}

export function useSingleFlight(onBusyChange?: (busy: boolean) => void) {
  const mounted = useMountedRef()
  const locked = useRef(false)
  const run = useCallback(
    async function runSingleFlight<T>(task: () => Promise<T>): Promise<T | undefined> {
      if (locked.current) return undefined
      locked.current = true
      onBusyChange?.(true)
      try {
        return await task()
      } finally {
        locked.current = false
        if (mounted.current) onBusyChange?.(false)
      }
    },
    [mounted, onBusyChange],
  )
  return { run, locked, mounted }
}
