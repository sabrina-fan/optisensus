import { assistantFail } from './errors.js'

// A lookup can race the first submission before it becomes visible to the gateway.
// Coalesce local callers until the durable receipt or a pending response is available.
export function coalesce<T>() {
  const pending = new Map<string, { fingerprint: string; result: Promise<T> }>()
  return async (id: string, fingerprint: string, start: () => Promise<T>) => {
    const running = pending.get(id)
    if (running) {
      if (running.fingerprint !== fingerprint)
        return assistantFail('INVALID_ASSISTANT_INPUT', '同一请求键不能更换请求内容')
      return running.result
    }
    const result = start()
    pending.set(id, { fingerprint, result })
    try {
      return await result
    } finally {
      pending.delete(id)
    }
  }
}
