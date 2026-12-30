'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  getStudioCreationBatch,
  listStudioCreationBatches,
  cancelStudioCreationBatchPending,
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

function useBatchHistory(
  context: BatchOperationContext,
  batch: CreationBatch | null,
  latestBatchId: string | null,
  loading: boolean,
) {
  const [history, setHistory] = useState<CreationBatch[]>([])
  const [all, setAll] = useState(false)
  const [notice, setNotice] = useState('')
  const batches = useMemo(() => {
    if (!batch) return history
    const others = history.filter((row) => row.id !== batch.id)
    return [batch, ...others].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [batch, history])

  const refresh = useCallback(
    async (preferred?: string) => {
      const { base, bookId, mounted, identityRef, identity, seq } = context
      const { setLoading, setBatchValue, setError } = context
      if (!isBatchCurrent(mounted, identityRef, identity)) return false
      const mine = ++seq.current
      const active = () => mine === seq.current && isBatchCurrent(mounted, identityRef, identity)
      setLoading(true)
      try {
        const rows = await listStudioCreationBatches(base, bookId)
        if (!active()) return false
        setHistory(rows)
        setBatchValue(rows.find((row) => row.id === preferred) ?? rows[0] ?? null)
        setError(null)
        setNotice('')
        return true
      } catch (caught) {
        if (active()) setError(errorText(caught))
        return false
      } finally {
        if (active()) setLoading(false)
      }
    },
    [context],
  )

  useEffect(() => {
    setHistory([])
    setAll(false)
    setNotice('')
    void refresh()
  }, [refresh])
  useEffect(() => {
    if (
      latestBatchId &&
      latestBatchId !== context.suppressLatest.current &&
      latestBatchId !== batch?.id &&
      !loading &&
      history.length > 0 &&
      !history.some((row) => row.id === latestBatchId)
    ) {
      context.suppressLatest.current = latestBatchId
      void refresh(latestBatchId)
    }
  }, [latestBatchId, batch?.id, history, loading, refresh, context])

  return { batches, all, setAll, notice, setNotice, refresh, setHistory }
}

async function cancelPending(
  context: BatchOperationContext,
  history: ReturnType<typeof useBatchHistory>,
  batch: CreationBatch,
) {
  const { base, bookId, seq, identityRef, identity, mounted, setLoading, setBatchValue, setError } = context
  const { setNotice, setHistory } = history
  const mine = ++seq.current
  const active = () => mine === seq.current && isBatchCurrent(mounted, identityRef, identity)
  setLoading(true)
  setNotice('')
  try {
    const result = await cancelStudioCreationBatchPending(base, bookId, batch.id)
    if (!active()) return
    setBatchValue(result.batch)
    setHistory((rows) => rows.map((row) => (row.id === result.batch.id ? result.batch : row)))
    setError(null)
    setNotice('本次取消 ' + result.cancelled + ' 条排队任务，制作中的视频继续完成。')
    void refreshOwnedStatus(context)
  } catch (caught) {
    if (active()) setError(errorText(caught))
  } finally {
    if (active()) setLoading(false)
  }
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

  const load = useCallback((batchId: string) => loadOwnedBatch(context, batchId), [context])
  const refreshStatus = useCallback(() => refreshOwnedStatus(context), [context])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  const history = useBatchHistory(context, batch, latestBatchId, loading)
  const { batches, all, setAll, notice, setNotice, refresh, setHistory } = history
  function select(id: string) {
    const next = batches.find((row) => row.id === id)
    setNotice('')
    if (next) apply(next)
    else setAll(true)
  }

  const cancel = () => (batch && !loading && !all ? cancelPending(context, history, batch) : undefined)
  function apply(next: CreationBatch) {
    if (!isBatchCurrent(mounted, identityRef, identity)) return
    setHistory([next, ...batches.filter((row) => row.id !== next.id)])
    setAll(false)
    suppressLatest.current = latestBatchId
    seq.current++
    setBatchValue(next)
    setLoading(false)
    setError(null)
  }
  return {
    batch: all ? null : batch,
    batches,
    all,
    select,
    cancel,
    notice,
    refresh,
    status,
    error,
    loading,
    setBatch: apply,
    load,
    refreshStatus,
  }
}
