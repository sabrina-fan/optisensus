'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export type PairingOperation = {
  busy: boolean
  run: <T>(action: (current: () => boolean) => Promise<T>) => Promise<T | undefined>
}

export function usePairingOperation(identity: string): PairingOperation {
  const [busy, setBusy] = useState(false)
  const identityRef = useRef(identity)
  identityRef.current = identity
  const mounted = useRef(true)
  const token = useRef(0)
  const active = useRef<number | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      active.current = null
    }
  }, [])

  useEffect(() => {
    active.current = null
    setBusy(false)
  }, [identity])

  const run = useCallback(
    async <T>(action: (current: () => boolean) => Promise<T>): Promise<T | undefined> => {
      if (!mounted.current || active.current !== null) return undefined
      const mine = (token.current += 1)
      const operationIdentity = identityRef.current
      active.current = mine
      setBusy(true)
      const current = (): boolean =>
        mounted.current && identityRef.current === operationIdentity && active.current === mine
      try {
        return await action(current)
      } finally {
        if (active.current === mine) {
          active.current = null
          if (mounted.current) setBusy(false)
        }
      }
    },
    [],
  )

  return { busy, run }
}
