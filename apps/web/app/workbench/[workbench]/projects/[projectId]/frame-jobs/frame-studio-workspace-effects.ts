'use client'

import { useEffect, useRef } from 'react'

export function useStudioMountEffect(input: {
  readonly scopeKey: string
  readonly refreshAssets: () => Promise<void>
  readonly refreshHistory: () => Promise<void>
  readonly restorePending: (isMounted: () => boolean) => Promise<void>
}): void {
  const latestRef = useRef(input)
  latestRef.current = input
  useEffect(() => {
    let mounted = true
    const current = latestRef.current
    void current.refreshAssets()
    void current.refreshHistory()
    void current.restorePending(() => mounted)
    return () => {
      mounted = false
    }
  }, [input.scopeKey])
}
