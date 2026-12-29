'use client'

import { useEffect, useRef, useState } from 'react'

export type PendingAction = () => void | Promise<void>

export type PendingActions = {
  pending: ReadonlySet<string>
  run: (key: string, action: PendingAction) => Promise<boolean>
}

export function usePendingActions(cooldownMs = 0): PendingActions {
  const locks = useRef(new Set<string>())
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const mounted = useRef(true)
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set())

  useEffect(() => {
    mounted.current = true
    const active = locks.current
    const scheduled = timers.current
    return () => {
      mounted.current = false
      active.clear()
      scheduled.forEach((timer) => clearTimeout(timer))
      scheduled.clear()
    }
  }, [])

  function snapshot() {
    if (mounted.current) setPending(new Set(locks.current))
  }

  function release(key: string) {
    locks.current.delete(key)
    snapshot()
  }

  async function run(key: string, action: PendingAction): Promise<boolean> {
    if (locks.current.has(key)) return false
    locks.current.add(key)
    snapshot()
    try {
      await action()
      return true
    } finally {
      if (locks.current.has(key)) {
        if (cooldownMs > 0) {
          const timer = setTimeout(() => {
            timers.current.delete(timer)
            release(key)
          }, cooldownMs)
          timers.current.add(timer)
        } else {
          release(key)
        }
      }
    }
  }

  return { pending, run }
}
