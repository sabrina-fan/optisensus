'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'

type EditApprovalRequestLease = {
  readonly kind: string
  readonly epoch: number
  readonly token: number
}

export type EditApprovalRequestControl = {
  readonly beginMutation: (kind: string) => EditApprovalRequestLease | null
  readonly finishMutation: (lease: EditApprovalRequestLease) => void
  readonly isCurrent: (lease: EditApprovalRequestLease) => boolean
  readonly nextDetail: () => number
  readonly isLatestDetail: (token: number) => boolean
}

export function useEditApprovalRequestControl(base: string): EditApprovalRequestControl {
  const mountedRef = useRef(true)
  const baseRef = useRef(base)
  const epochRef = useRef(0)
  const mutationSeqRef = useRef(0)
  const mutationRef = useRef<{ kind: string; token: number } | null>(null)
  const detailSeqRef = useRef(0)

  if (baseRef.current !== base) {
    baseRef.current = base
    epochRef.current += 1
    mutationRef.current = null
    detailSeqRef.current += 1
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      epochRef.current += 1
      mutationRef.current = null
      detailSeqRef.current += 1
    }
  }, [base])

  const current = useCallback(() => mountedRef.current && baseRef.current === base, [base])

  const beginMutation = useCallback(
    (kind: string): EditApprovalRequestLease | null => {
      if (!current() || mutationRef.current !== null) return null
      const token = ++mutationSeqRef.current
      mutationRef.current = { kind, token }
      return { kind, epoch: epochRef.current, token }
    },
    [current],
  )

  const finishMutation = useCallback((lease: EditApprovalRequestLease) => {
    if (lease.epoch !== epochRef.current) return
    if (mutationRef.current?.token !== lease.token) return
    mutationRef.current = null
  }, [])

  const isCurrent = useCallback(
    (lease: EditApprovalRequestLease) =>
      mountedRef.current && baseRef.current === base && lease.epoch === epochRef.current,
    [base],
  )

  const nextDetail = useCallback(() => ++detailSeqRef.current, [])
  const isLatestDetail = useCallback(
    (token: number) => mountedRef.current && baseRef.current === base && detailSeqRef.current === token,
    [base],
  )

  return useMemo(
    () => ({ beginMutation, finishMutation, isCurrent, nextDetail, isLatestDetail }),
    [beginMutation, finishMutation, isCurrent, nextDetail, isLatestDetail],
  )
}
