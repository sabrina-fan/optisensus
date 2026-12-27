const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:'])

export function uploadGrantUrl(raw: string, partNumber: number): string | undefined {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return undefined
  }
  if (!SAFE_URL_PROTOCOLS.has(url.protocol) || url.searchParams.has('transport')) return undefined
  url.searchParams.set('partNumber', String(partNumber))
  return url.toString()
}

export function uploadPartPlanMatches(byteSize: number, partSizeBytes: number, partCount: number): boolean {
  if (!Number.isSafeInteger(partSizeBytes) || partSizeBytes <= 0) return false
  if (!Number.isSafeInteger(partCount) || partCount <= 0) return false
  return partCount === Math.ceil(byteSize / partSizeBytes)
}

export function partRange(
  byteSize: number,
  partSizeBytes: number,
  partNumber: number,
): { readonly start: number; readonly end: number } {
  const start = (partNumber - 1) * partSizeBytes
  return { start, end: Math.min(byteSize, start + partSizeBytes) }
}

export async function discardResponseBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined)
}

export async function readBoundedResponseText(
  response: Response,
  limit: number,
): Promise<string | undefined> {
  if (response.body === null) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > limit) {
        await reader.cancel().catch(() => undefined)
        return undefined
      }
      chunks.push(value)
    }
  } catch {
    await reader.cancel().catch(() => undefined)
    return undefined
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

export type BoundedResponseRead =
  | { readonly ok: true; readonly bytes: Buffer }
  | { readonly ok: false; readonly reason: 'too_large' | 'unreadable' }

export async function readBoundedResponse(response: Response, limit: number): Promise<BoundedResponseRead> {
  if (response.body === null) return { ok: true, bytes: Buffer.alloc(0) }
  if (!Number.isSafeInteger(limit) || limit < 0) return { ok: false, reason: 'too_large' }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > limit) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, reason: 'too_large' }
      }
      chunks.push(value)
    }
  } catch {
    await reader.cancel().catch(() => undefined)
    return { ok: false, reason: 'unreadable' }
  }
  const bytes = Buffer.allocUnsafe(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, bytes }
}

export async function readBoundedResponseBytes(
  response: Response,
  limit: number,
): Promise<Buffer | undefined> {
  const result = await readBoundedResponse(response, limit)
  return result.ok ? result.bytes : undefined
}
