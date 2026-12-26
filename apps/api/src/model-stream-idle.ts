// The same deadline covers headers, the first byte and gaps between body reads.
export function modelStreamIdle(timeoutMs: number, downstream?: AbortSignal) {
  const controller = new AbortController()
  const { signal } = controller
  const abort = (): void => {
    clearTimeout(timer)
    downstream?.removeEventListener('abort', abort)
    controller.abort()
  }
  const timer = setTimeout(abort, timeoutMs)
  downstream?.addEventListener('abort', abort, { once: true })
  if (downstream?.aborted) abort()

  function watch(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
    signal.throwIfAborted()
    timer.refresh()
    const progress = new TransformStream<Uint8Array, Uint8Array>({
      start(output) {
        // Unblock a pending write even when the consumer hasn't requested its next chunk.
        signal.addEventListener('abort', () => output.error(signal.reason), { once: true })
      },
      transform(bytes, output) {
        if (bytes.byteLength > 0 && !signal.aborted) timer.refresh()
        output.enqueue(bytes)
      },
    })
    return body.pipeThrough(progress, { signal })
  }

  // A generator's finally doesn't run before the first next(), or while next() is blocked.
  function cancellable<T>(events: AsyncGenerator<T>): AsyncGenerator<T> {
    const finish = events.return.bind(events)
    const fail = events.throw.bind(events)
    events.return = (value) => {
      abort()
      return finish(value)
    }
    events.throw = (error: unknown) => {
      abort()
      return fail(error)
    }
    return events
  }

  return { signal, abort, watch, cancellable }
}
