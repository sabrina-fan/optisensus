'use client'

import { useCallback, useEffect, useState } from 'react'
import { errorMessage } from './admin-console-ui.ts'

export type AdminAsyncState<T> = {
  data: T | undefined
  loading: boolean
  error: string | null
  reload: () => void
}

export function useAdminData<T>(loader: () => Promise<T>, deps: readonly unknown[]): AdminAsyncState<T> {
  const [data, setData] = useState<T | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    loader()
      .then((loaded) => {
        if (!active) return
        setData(loaded)
        setError(null)
      })
      .catch((reason: unknown) => {
        if (active) setError(errorMessage(reason))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [version, ...deps])

  const reload = useCallback(() => setVersion((current) => current + 1), [])
  return { data, loading, error, reload }
}
