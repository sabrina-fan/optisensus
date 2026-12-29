'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'

export type HistoryActionLease = {
  readonly label: string
  readonly epoch: number
  readonly token: number
}

export type HistoryActionGate = {
  readonly begin: (label: string) => HistoryActionLease | null
  readonly finish: (lease: HistoryActionLease) => void
  readonly isCurrent: (lease: HistoryActionLease) => boolean
}

export function useHistoryActionGate(base: string): HistoryActionGate {
  const mountedRef = useRef(true)
  const baseRef = useRef(base)
  const epochRef = useRef(0)
  const tokenRef = useRef(0)
  const activeRef = useRef<{ epoch: number; token: number } | null>(null)

  if (baseRef.current !== base) {
    baseRef.current = base
    epochRef.current += 1
    activeRef.current = null
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      epochRef.current += 1
      activeRef.current = null
    }
  }, [])

  const current = useCallback(() => mountedRef.current && baseRef.current === base, [base])
  const begin = useCallback(
    (label: string): HistoryActionLease | null => {
      if (!current() || activeRef.current !== null) return null
      const token = ++tokenRef.current
      const epoch = epochRef.current
      activeRef.current = { epoch, token }
      return { label, epoch, token }
    },
    [current],
  )
  const finish = useCallback((lease: HistoryActionLease) => {
    if (lease.epoch !== epochRef.current) return
    if (activeRef.current?.token !== lease.token) return
    activeRef.current = null
  }, [])
  const isCurrent = useCallback(
    (lease: HistoryActionLease) => current() && lease.epoch === epochRef.current,
    [current],
  )

  return useMemo(() => ({ begin, finish, isCurrent }), [begin, finish, isCurrent])
}
