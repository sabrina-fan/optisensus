'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { animationErrorText, fetchAnimationConsistency } from '../../../../../../lib/animation-client.ts'
import { latestRenderOf } from '../../../../../../lib/animation-model.ts'
import type { AnimationConsistency, AnimationSnapshotDetail } from '../../../../../../lib/animation-types.ts'

export type ConsistencyState = 'idle' | 'pending' | 'loading' | 'ok' | 'mismatch' | 'error'

export function useAnimationConsistency(base: string) {
  const [consistency, setConsistency] = useState<AnimationConsistency | null>(null)
  const [state, setState] = useState<ConsistencyState>('idle')
  const [error, setError] = useState<string | null>(null)
  const requestRef = useRef(0)

  useEffect(
    () => () => {
      requestRef.current += 1
    },
    [],
  )

  const load = useCallback(
    async (snapshotId: string) => {
      const request = ++requestRef.current
      setState('loading')
      setError(null)
      try {
        const next = await fetchAnimationConsistency(base, snapshotId)
        if (requestRef.current !== request) return
        setConsistency(next)
        setState(next.ok ? 'ok' : 'mismatch')
      } catch (cause) {
        if (requestRef.current !== request) return
        setConsistency(null)
        setState('error')
        setError(animationErrorText(cause, '动画一致性核对失败'))
      }
    },
    [base],
  )

  const reset = useCallback(() => {
    requestRef.current += 1
    setConsistency(null)
    setState('idle')
    setError(null)
  }, [])

  const pending = useCallback(() => {
    requestRef.current += 1
    setConsistency(null)
    setState('pending')
    setError(null)
  }, [])

  return { consistency, state, error, load, reset, pending }
}

export type AnimationConsistencyController = ReturnType<typeof useAnimationConsistency>

export function useAutoAnimationConsistency(
  selectedId: string,
  detail: AnimationSnapshotDetail | null,
  consistency: AnimationConsistencyController,
): void {
  const { load, pending } = consistency
  useEffect(() => {
    if (!selectedId || !detail || detail.snapshot.snapshotId !== selectedId) return
    const preview = latestRenderOf(detail.renders, 'preview')
    const final = latestRenderOf(detail.renders, 'final')
    if (!preview || !final) {
      pending()
      return
    }
    void load(selectedId)
  }, [selectedId, detail, load, pending])
}
