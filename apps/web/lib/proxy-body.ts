export type BoundedRead =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly tooLarge: boolean; readonly unreadable: boolean }

function cancelOnAbort(reader: ReadableStreamDefaultReader<Uint8Array>, signal?: AbortSignal) {
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  if (signal?.aborted) cancel()
  else signal?.addEventListener('abort', cancel, { once: true })
  return () => signal?.removeEventListener('abort', cancel)
}

export async function readBoundedStream(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
  signal?: AbortSignal,
): Promise<BoundedRead> {
  if (body === null) return { ok: true, bytes: new Uint8Array() }
  const reader = body.getReader()
  const detach = cancelOnAbort(reader, signal)
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (signal?.aborted) return { ok: false, tooLarge: false, unreadable: true }
      if (done) break
      total += value.byteLength
      if (total > limit) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, tooLarge: true, unreadable: false }
      }
      chunks.push(value)
    }
  } catch {
    await reader.cancel().catch(() => undefined)
    return { ok: false, tooLarge: false, unreadable: true }
  } finally {
    detach()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, bytes }
}

export function declaredLengthExceeds(request: Request, limit: number): boolean {
  const raw = request.headers.get('content-length')?.trim()
  if (raw === undefined || !/^\d+$/u.test(raw)) return false
  return Number(raw) > limit
}

export async function readBoundedResponseText(
  response: Response,
  limit: number,
): Promise<string | undefined> {
  const result = await readBoundedStream(response.body, limit)
  if (!result.ok) return undefined
  return new TextDecoder().decode(result.bytes)
}

export async function cancelBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined)
}

export function requestSignalWithTimeout(request: Request, timeoutMs: number): AbortSignal {
  return AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)])
}

export function streamingInit(init: RequestInit, streaming: boolean): RequestInit {
  return streaming ? ({ ...init, duplex: 'half' } as RequestInit) : init
}

export type OpenBodyResult =
  | {
      readonly ok: true
      readonly body: ArrayBuffer | ReadableStream<Uint8Array> | undefined
      readonly streaming: boolean
    }
  | { readonly ok: false; readonly tooLarge: boolean; readonly unreadable: boolean }

/**
 * Reads at most `prefixBytes` upfront so clearly oversized or small requests are decided before
 * contacting upstream, then streams the remainder under the same cumulative limit.
 */
export async function openBoundedRequestBody(
  request: Request,
  limit: number,
  prefixBytes: number,
  onTooLarge: () => void,
): Promise<OpenBodyResult> {
  if (declaredLengthExceeds(request, limit)) {
    await request.body?.cancel().catch(() => undefined)
    return { ok: false, tooLarge: true, unreadable: false }
  }
  const source = request.body
  if (source === null) return { ok: true, body: undefined, streaming: false }
  const reader = source.getReader()
  const detach = cancelOnAbort(reader, request.signal)
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (total < prefixBytes) {
      const { done, value } = await reader.read()
      if (request.signal.aborted) return { ok: false, tooLarge: false, unreadable: true }
      if (done) {
        const combined = new Uint8Array(total)
        let offset = 0
        for (const chunk of chunks) {
          combined.set(chunk, offset)
          offset += chunk.byteLength
        }
        if (total === 0) return { ok: true, body: undefined, streaming: false }
        const copy = new ArrayBuffer(total)
        new Uint8Array(copy).set(combined)
        return { ok: true, body: copy, streaming: false }
      }
      total += value.byteLength
      if (total > limit) {
        onTooLarge()
        await reader.cancel().catch(() => undefined)
        return { ok: false, tooLarge: true, unreadable: false }
      }
      chunks.push(value)
    }
  } catch {
    await reader.cancel().catch(() => undefined)
    return { ok: false, tooLarge: false, unreadable: true }
  } finally {
    detach()
  }
  const stream = boundedBodyStream(reader, chunks, total, limit, onTooLarge)
  return { ok: true, body: stream, streaming: true }
}

function boundedBodyStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  chunks: Uint8Array[],
  initialTotal: number,
  limit: number,
  onTooLarge: () => void,
): ReadableStream<Uint8Array> {
  let total = initialTotal
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          controller.close()
          return
        }
        total += value.byteLength
        if (total > limit) {
          onTooLarge()
          await reader.cancel().catch(() => undefined)
          controller.error(new Error('REQUEST_BODY_TOO_LARGE'))
          return
        }
        controller.enqueue(value)
      } catch (error) {
        controller.error(error)
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => undefined)
    },
  })
}
