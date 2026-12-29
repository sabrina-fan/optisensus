'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from './admin-console-ui.ts'

type AdminAsyncState<T> = {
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
  const requestId = useRef(0)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    const id = ++requestId.current
    setLoading(true)
    loader()
      .then((loaded) => {
        if (!mounted.current || id !== requestId.current) return
        setData(loaded)
        setError(null)
      })
      .catch((reason: unknown) => {
        if (!mounted.current || id !== requestId.current) return
        setError(errorMessage(reason))
      })
      .finally(() => {
        if (!mounted.current || id !== requestId.current) return
        setLoading(false)
      })
    return () => {
      if (requestId.current === id) requestId.current += 1
    }
  }, [version, ...deps])

  const reload = useCallback(() => setVersion((current) => current + 1), [])
  return { data, loading, error, reload }
}
