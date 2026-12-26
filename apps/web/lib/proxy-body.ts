export type BoundedRead =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly tooLarge: boolean; readonly unreadable: boolean }

export async function readBoundedStream(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<BoundedRead> {
  if (body === null) return { ok: true, bytes: new Uint8Array() }
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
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

export type BufferedBodyResult =
  | { readonly ok: true; readonly body: ArrayBuffer | undefined }
  | { readonly ok: false; readonly tooLarge: boolean }

export async function bufferRequestBody(
  request: Request,
  limit: number,
  method: string,
): Promise<BufferedBodyResult> {
  if (method === 'GET' || method === 'HEAD') return { ok: true, body: undefined }
  if (declaredLengthExceeds(request, limit)) {
    await request.body?.cancel().catch(() => undefined)
    return { ok: false, tooLarge: true }
  }
  const result = await readBoundedStream(request.body, limit)
  if (!result.ok) return { ok: false, tooLarge: result.tooLarge }
  if (result.bytes.byteLength === 0) return { ok: true, body: undefined }
  const copy = new ArrayBuffer(result.bytes.byteLength)
  new Uint8Array(copy).set(result.bytes)
  return { ok: true, body: copy }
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

export function boundedRequestStream(
  request: Request,
  limit: number,
  onTooLarge: () => void,
): ReadableStream<Uint8Array> | null {
  const source = request.body
  if (source === null) return null
  const reader = source.getReader()
  let total = 0
  return new ReadableStream<Uint8Array>({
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
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (total < prefixBytes) {
      const { done, value } = await reader.read()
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
