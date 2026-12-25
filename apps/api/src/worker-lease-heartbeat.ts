export function startLeaseHeartbeat(input: {
  readonly leaseMs: number
  readonly renew: () => Promise<boolean>
}): () => void {
  const intervalMs = Math.max(10, Math.floor(input.leaseMs / 3))
  let stopped = false
  let pending = false
  const timer = setInterval(() => {
    if (stopped || pending) return
    pending = true
    void input
      .renew()
      .catch(() => undefined)
      .finally(() => {
        pending = false
      })
  }, intervalMs)
  timer.unref()
  return () => {
    stopped = true
    clearInterval(timer)
  }
}
