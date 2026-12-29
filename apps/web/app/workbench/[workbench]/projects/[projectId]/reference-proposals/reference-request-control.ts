'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'

type ReferenceRequestLease = {
  readonly epoch: number
  readonly token: number
}

export type ReferenceRequestControl = {
  readonly begin: () => ReferenceRequestLease | null
  readonly finish: (lease: ReferenceRequestLease) => void
  readonly isCurrent: (lease: ReferenceRequestLease) => boolean
  readonly invalidate: () => void
  readonly nextSequence: () => number
  readonly isLatestSequence: (token: number) => boolean
}

export function useReferenceRequestControl(scopeKey: string): ReferenceRequestControl {
  const mountedRef = useRef(true)
  const scopeRef = useRef(scopeKey)
  const epochRef = useRef(0)
  const mutationRef = useRef<number | null>(null)
  const sequenceRef = useRef(0)

  if (scopeRef.current !== scopeKey) {
    scopeRef.current = scopeKey
    epochRef.current += 1
    mutationRef.current = null
    sequenceRef.current += 1
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      epochRef.current += 1
      mutationRef.current = null
      sequenceRef.current += 1
    }
  }, [])

  const current = useCallback(() => mountedRef.current && scopeRef.current === scopeKey, [scopeKey])
  const begin = useCallback((): ReferenceRequestLease | null => {
    if (!current() || mutationRef.current !== null) return null
    const token = ++sequenceRef.current
    mutationRef.current = token
    return { epoch: epochRef.current, token }
  }, [current])
  const finish = useCallback((lease: ReferenceRequestLease) => {
    if (lease.epoch !== epochRef.current) return
    if (mutationRef.current !== lease.token) return
    mutationRef.current = null
  }, [])
  const isCurrent = useCallback(
    (lease: ReferenceRequestLease) => current() && lease.epoch === epochRef.current,
    [current],
  )
  const invalidate = useCallback(() => {
    epochRef.current += 1
    mutationRef.current = null
    sequenceRef.current += 1
  }, [])
  const nextSequence = useCallback(() => ++sequenceRef.current, [])
  const isLatestSequence = useCallback(
    (token: number) => current() && sequenceRef.current === token,
    [current],
  )

  return useMemo(
    () => ({ begin, finish, isCurrent, invalidate, nextSequence, isLatestSequence }),
    [begin, finish, invalidate, isCurrent, isLatestSequence, nextSequence],
  )
}
