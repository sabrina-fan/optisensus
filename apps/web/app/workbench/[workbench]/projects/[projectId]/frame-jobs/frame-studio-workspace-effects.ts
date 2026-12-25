'use client'

import { useEffect } from 'react'

export function useStudioMountEffect(input: {
  readonly refreshAssets: () => Promise<void>
  readonly refreshHistory: () => Promise<void>
  readonly restorePending: (isMounted: () => boolean) => Promise<void>
}): void {
  useEffect(() => {
    let mounted = true
    void input.refreshAssets()
    void input.refreshHistory()
    void input.restorePending(() => mounted)
    return () => {
      mounted = false
    }
  }, [])
}
