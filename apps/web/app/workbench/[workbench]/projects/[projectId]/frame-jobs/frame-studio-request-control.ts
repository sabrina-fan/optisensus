'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'

type StudioRequestLease = {
  readonly kind: string
  readonly epoch: number
  readonly token: number
}

export type StudioRequestGuard = {
  readonly begin: (kind: string) => StudioRequestLease | null
  readonly finish: (lease: StudioRequestLease) => void
  readonly isCurrent: (lease: StudioRequestLease) => boolean
  readonly next: (kind: string) => number
  readonly isLatest: (kind: string, token: number) => boolean
}

export function useStudioRequestGuard(scopeKey: string): StudioRequestGuard {
  const mountedRef = useRef(true)
  const scopeRef = useRef(scopeKey)
  const epochRef = useRef(0)
  const busyRef = useRef(new Map<string, number>())
  const sequenceRef = useRef(new Map<string, number>())

  if (scopeRef.current !== scopeKey) {
    scopeRef.current = scopeKey
    epochRef.current += 1
    busyRef.current.clear()
    sequenceRef.current.clear()
  }

  useEffect(() => {
    const busy = busyRef.current
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      epochRef.current += 1
      busy.clear()
    }
  }, [scopeKey])

  const current = useCallback(() => mountedRef.current && scopeRef.current === scopeKey, [scopeKey])

  const begin = useCallback(
    (kind: string): StudioRequestLease | null => {
      if (!current() || busyRef.current.has(kind)) return null
      const token = (sequenceRef.current.get(kind) ?? 0) + 1
      sequenceRef.current.set(kind, token)
      busyRef.current.set(kind, token)
      return { kind, epoch: epochRef.current, token }
    },
    [current],
  )

  const finish = useCallback((lease: StudioRequestLease) => {
    if (lease.epoch !== epochRef.current) return
    if (busyRef.current.get(lease.kind) !== lease.token) return
    busyRef.current.delete(lease.kind)
  }, [])

  const isCurrent = useCallback(
    (lease: StudioRequestLease) =>
      mountedRef.current && scopeRef.current === scopeKey && lease.epoch === epochRef.current,
    [scopeKey],
  )

  const next = useCallback((kind: string): number => {
    const token = (sequenceRef.current.get(kind) ?? 0) + 1
    sequenceRef.current.set(kind, token)
    return token
  }, [])

  const isLatest = useCallback(
    (kind: string, token: number) =>
      mountedRef.current && scopeRef.current === scopeKey && sequenceRef.current.get(kind) === token,
    [scopeKey],
  )

  return useMemo(
    () => ({ begin, finish, isCurrent, next, isLatest }),
    [begin, finish, isCurrent, next, isLatest],
  )
}
