'use client'

import { useEffect, useRef, useState } from 'react'

// Share a key for mutually exclusive actions. Independent entries can run in parallel.
export function useAssetAction(cooldownMs = 0) {
  const locks = useRef(new Set<string>())
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    const active = locks.current
    const scheduled = timers.current
    return () => {
      active.clear()
      scheduled.forEach(clearTimeout)
      scheduled.clear()
    }
  }, [])
  async function run(key: string, action: () => void | Promise<void>) {
    if (locks.current.has(key)) return
    locks.current.add(key)
    setPending(new Set(locks.current))
    function release() {
      locks.current.delete(key)
      setPending(new Set(locks.current))
    }
    try {
      await action()
    } finally {
      if (locks.current.has(key)) {
        if (cooldownMs > 0) {
          const timer = setTimeout(() => {
            timers.current.delete(timer)
            release()
          }, cooldownMs)
          timers.current.add(timer)
        } else release()
      }
    }
  }
  return { pending, run }
}
