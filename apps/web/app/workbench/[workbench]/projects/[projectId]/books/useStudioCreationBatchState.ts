'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  getStudioCreationBatch,
  getStudioCreationBatchStatus,
  type CreationBatch,
  type CreationBatchStatus,
} from '../../../../../../lib/book-studio-creation-batch-client.ts'
import type { CreationCatalog } from '../../../../../../lib/book-studio-creation-client.ts'
import { errorText } from './book-studio-format.ts'

function latestBatchIdOf(catalog: CreationCatalog | null): string | null {
  if (catalog?.latestBatchId) return catalog.latestBatchId
  const runs = catalog?.runs ?? []
  for (let index = runs.length - 1; index >= 0; index -= 1) {
    const batchId = runs[index]?.batchId
    if (typeof batchId === 'string' && batchId.length > 0) return batchId
  }
  return null
}

export type CreationBatchStateController = ReturnType<typeof useCreationBatchState>

type ValueSetter<T> = Dispatch<SetStateAction<T>>

type BatchRequestRefs = {
  mounted: { current: boolean }
  identityRef: { current: string }
  seq: { current: number }
  statusSeq: { current: number }
  suppressLatest: { current: string | null }
}

type BatchOperationContext = BatchRequestRefs & {
  base: string
  bookId: string
  identity: string
  setBatchValue: ValueSetter<CreationBatch | null>
  setStatus: ValueSetter<CreationBatchStatus | null>
  setError: ValueSetter<string | null>
  setLoading: ValueSetter<boolean>
}

type BatchOperationInput = Omit<BatchOperationContext, keyof BatchRequestRefs>

function useBatchRequestRefs(
  identity: string,
  setBatchValue: ValueSetter<CreationBatch | null>,
  setStatus: ValueSetter<CreationBatchStatus | null>,
  setError: ValueSetter<string | null>,
  setLoading: ValueSetter<boolean>,
): BatchRequestRefs {
  const identityRef = useRef(identity)
  identityRef.current = identity
  const previousIdentity = useRef(identity)
  const mounted = useRef(true)
  const seq = useRef(0)
  const statusSeq = useRef(0)
  const suppressLatest = useRef<string | null>(null)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      seq.current += 1
      statusSeq.current += 1
    }
  }, [])

  useEffect(() => {
    if (previousIdentity.current === identity) return
    previousIdentity.current = identity
    suppressLatest.current = null
    seq.current += 1
    statusSeq.current += 1
    setBatchValue(null)
    setStatus(null)
    setError(null)
    setLoading(false)
  }, [identity, setBatchValue, setError, setLoading, setStatus])
  return { mounted, identityRef, seq, statusSeq, suppressLatest }
}

function isBatchCurrent(
  mounted: { current: boolean },
  identityRef: { current: string },
  identity: string,
): boolean {
  return mounted.current && identityRef.current === identity
}

async function loadOwnedBatch(context: BatchOperationContext, batchId: string): Promise<boolean> {
  if (!isBatchCurrent(context.mounted, context.identityRef, context.identity)) return false
  const mine = (context.seq.current += 1)
  const active = (): boolean =>
    isBatchCurrent(context.mounted, context.identityRef, context.identity) && mine === context.seq.current
  context.setLoading(true)
  try {
    const next = await getStudioCreationBatch(context.base, context.bookId, batchId)
    if (!active()) return false
    context.setBatchValue(next)
    context.setError(null)
    return true
  } catch (caught) {
    if (active()) context.setError(errorText(caught))
    return false
  } finally {
    if (active()) context.setLoading(false)
  }
}

async function refreshOwnedStatus(context: BatchOperationContext): Promise<void> {
  if (!isBatchCurrent(context.mounted, context.identityRef, context.identity)) return
  const mine = (context.statusSeq.current += 1)
  const active = (): boolean =>
    isBatchCurrent(context.mounted, context.identityRef, context.identity) &&
    mine === context.statusSeq.current
  try {
    const next = await getStudioCreationBatchStatus(context.base, context.bookId)
    if (active()) context.setStatus(next)
  } catch (caught) {
    if (active()) context.setError(errorText(caught))
  }
}

function useBatchOperationContext(input: BatchOperationInput, refs: BatchRequestRefs) {
  const { base, bookId, identity, setBatchValue, setStatus, setError, setLoading } = input
  const { mounted, identityRef, seq, statusSeq, suppressLatest } = refs
  return useMemo<BatchOperationContext>(
    () => ({
      base,
      bookId,
      identity,
      setBatchValue,
      setStatus,
      setError,
      setLoading,
      mounted,
      identityRef,
      seq,
      statusSeq,
      suppressLatest,
    }),
    [
      base,
      bookId,
      identity,
      identityRef,
      mounted,
      seq,
      setBatchValue,
      setError,
      setLoading,
      setStatus,
      statusSeq,
      suppressLatest,
    ],
  )
}

export function useCreationBatchState(base: string, bookId: string, catalog: CreationCatalog | null) {
  const [batch, setBatchValue] = useState<CreationBatch | null>(null)
  const [status, setStatus] = useState<CreationBatchStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const identity = `${base}\0${bookId}`
  const { identityRef, mounted, seq, statusSeq, suppressLatest } = useBatchRequestRefs(
    identity,
    setBatchValue,
    setStatus,
    setError,
    setLoading,
  )
  const latestBatchId = useMemo(() => latestBatchIdOf(catalog), [catalog])
  const context = useBatchOperationContext(
    { base, bookId, identity, setBatchValue, setStatus, setError, setLoading },
    { mounted, identityRef, seq, statusSeq, suppressLatest },
  )

  const setBatch = useCallback(
    (next: CreationBatch) => {
      if (!isBatchCurrent(mounted, identityRef, identity)) return
      suppressLatest.current = latestBatchId
      seq.current += 1
      setBatchValue(next)
      setError(null)
    },
    [identity, identityRef, latestBatchId, mounted, seq, setBatchValue, setError, suppressLatest],
  )
  const load = useCallback((batchId: string) => loadOwnedBatch(context, batchId), [context])
  const refreshStatus = useCallback(() => refreshOwnedStatus(context), [context])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  useEffect(() => {
    if (latestBatchId === null || latestBatchId === suppressLatest.current) return
    suppressLatest.current = null
    if (latestBatchId !== batch?.id) void load(latestBatchId)
  }, [latestBatchId, batch?.id, load, suppressLatest])

  return { batch, status, error, loading, setBatch, load, refreshStatus }
}
