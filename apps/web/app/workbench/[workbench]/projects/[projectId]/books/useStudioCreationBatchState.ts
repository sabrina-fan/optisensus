'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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

export function useCreationBatchState(base: string, bookId: string, catalog: CreationCatalog | null) {
  const [batch, setBatchValue] = useState<CreationBatch | null>(null)
  const [status, setStatus] = useState<CreationBatchStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const seq = useRef(0)
  const suppressLatest = useRef<string | null>(null)
  const latestBatchId = useMemo(() => latestBatchIdOf(catalog), [catalog])

  const setBatch = useCallback(
    (next: CreationBatch) => {
      suppressLatest.current = latestBatchId
      seq.current += 1
      setBatchValue(next)
      setError(null)
    },
    [latestBatchId],
  )

  const load = useCallback(
    async (batchId: string): Promise<boolean> => {
      const mine = (seq.current += 1)
      setLoading(true)
      try {
        const next = await getStudioCreationBatch(base, bookId, batchId)
        if (mine !== seq.current) return false
        setBatchValue(next)
        setError(null)
        return true
      } catch (caught) {
        if (mine === seq.current) setError(errorText(caught))
        return false
      } finally {
        if (mine === seq.current) setLoading(false)
      }
    },
    [base, bookId],
  )

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await getStudioCreationBatchStatus(base, bookId))
    } catch (caught) {
      setError(errorText(caught))
    }
  }, [base, bookId])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  useEffect(() => {
    if (latestBatchId === null || latestBatchId === suppressLatest.current) return
    suppressLatest.current = null
    if (latestBatchId !== batch?.id) void load(latestBatchId)
  }, [latestBatchId, batch?.id, load])

  return { batch, status, error, loading, setBatch, load, refreshStatus }
}
