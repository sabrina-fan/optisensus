'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { LatestRequestGate } from './latest-request.ts'

export function useLatestRequest(): LatestRequestGate {
  const ref = useRef<LatestRequestGate | null>(null)
  if (ref.current === null) ref.current = new LatestRequestGate()
  const gate = ref.current
  useEffect(() => () => gate.invalidate(), [gate])
  return gate
}

export type LatestResourceOptions<T> = {
  target: string | null
  revision?: string | number
  initial: T
  load: () => Promise<T>
  errorOf: (cause: unknown) => string
  resetOnTargetChange?: boolean
}

export type LatestResource<T> = {
  data: T
  loading: boolean
  error: string | null
  setData: Dispatch<SetStateAction<T>>
  reload: () => void
}

export function useLatestResource<T>(options: LatestResourceOptions<T>): LatestResource<T> {
  const { target, revision = 0, initial, resetOnTargetChange = false } = options
  const gate = useLatestRequest()
  const loadRef = useRef(options.load)
  const errorRef = useRef(options.errorOf)
  const initialRef = useRef(initial)
  loadRef.current = options.load
  errorRef.current = options.errorOf
  initialRef.current = initial
  const targetRef = useRef<string | null>(null)
  const [data, setDataState] = useState(initial)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  useEffect(() => {
    const changed = targetRef.current !== target
    targetRef.current = target
    if (target === null) {
      if (changed || resetOnTargetChange) setDataState(initialRef.current)
      setLoading(false)
      setError(null)
      return
    }
    if (changed && resetOnTargetChange) setDataState(initialRef.current)
    const ticket = gate.begin()
    setLoading(true)
    setError(null)
    void loadRef
      .current()
      .then(
        (loaded) => {
          if (gate.isCurrent(ticket)) setDataState(loaded)
        },
        (cause: unknown) => {
          if (gate.isCurrent(ticket)) setError(errorRef.current(cause))
        },
      )
      .finally(() => {
        if (gate.isCurrent(ticket)) setLoading(false)
      })
    return () => {
      gate.invalidate()
    }
  }, [gate, reloadToken, resetOnTargetChange, revision, target])
  const setData = useCallback<Dispatch<SetStateAction<T>>>(
    (update) => {
      gate.invalidate()
      setLoading(false)
      setError(null)
      setDataState(update)
    },
    [gate],
  )
  const reload = useCallback(() => setReloadToken((value) => value + 1), [])
  return { data, loading, error, setData, reload }
}
