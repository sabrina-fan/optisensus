export function startLeaseHeartbeat(input: {
  readonly leaseMs: number
  readonly renew: () => Promise<boolean>
  readonly onLost?: () => void
}): () => void {
  const intervalMs = Math.max(10, Math.floor(input.leaseMs / 3))
  let stopped = false
  let pending = false
  let timer: ReturnType<typeof setInterval> | undefined
  const stop = () => {
    stopped = true
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
  }
  timer = setInterval(() => {
    if (stopped || pending) return
    pending = true
    void input
      .renew()
      .then((renewed) => {
        if (renewed) return
        stop()
        input.onLost?.()
      })
      .catch(() => {
        stop()
        input.onLost?.()
      })
      .finally(() => {
        pending = false
      })
  }, intervalMs)
  timer.unref()
  return stop
}
