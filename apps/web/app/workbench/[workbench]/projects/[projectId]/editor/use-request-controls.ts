'use client'

import { useCallback, useEffect, useRef } from 'react'

export function useSingleFlight() {
  const inFlightRef = useRef(false)

  return useCallback(async <T>(task: () => Promise<T>, skipped: T): Promise<T> => {
    if (inFlightRef.current) return skipped
    inFlightRef.current = true
    try {
      return await task()
    } finally {
      inFlightRef.current = false
    }
  }, [])
}

export type SingleFlight = ReturnType<typeof useSingleFlight>

export function useLatestRequest() {
  const requestRef = useRef(0)

  useEffect(
    () => () => {
      requestRef.current += 1
    },
    [],
  )

  const begin = useCallback(() => {
    requestRef.current += 1
    return requestRef.current
  }, [])

  const invalidate = useCallback(() => {
    requestRef.current += 1
  }, [])

  const isCurrent = useCallback((request: number) => requestRef.current === request, [])

  return { begin, invalidate, isCurrent }
}

export type LatestRequest = ReturnType<typeof useLatestRequest>
