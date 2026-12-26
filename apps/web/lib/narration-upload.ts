import { partBoundsOf, totalPartCount } from './upload-stream.ts'

export async function sha256HexOf(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy)
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('')
}

export type UploadPartTicket = {
  partSizeBytes: number
  partCount: number
  uploadGrant: { url: string; method: string }
  contentType: string
}

export async function uploadParts(
  source: Blob | Uint8Array,
  ticket: UploadPartTicket,
  label = '首段视频',
): Promise<void> {
  const byteSize = source instanceof Blob ? source.size : source.byteLength
  if (totalPartCount(byteSize, ticket.partSizeBytes) !== ticket.partCount) {
    throw new Error(`${label}上传会话异常`)
  }
  const separator = ticket.uploadGrant.url.includes('?') ? '&' : '?'
  for (let index = 0; index < ticket.partCount; index += 1) {
    const partNumber = index + 1
    const bounds = partBoundsOf(byteSize, ticket.partSizeBytes, partNumber)
    if (bounds === undefined) throw new Error(`${label}上传会话异常`)
    const chunk =
      source instanceof Blob
        ? source.slice(bounds.start, bounds.end)
        : source.subarray(bounds.start, bounds.end)
    const response = await fetch(`${ticket.uploadGrant.url}${separator}partNumber=${partNumber}`, {
      method: ticket.uploadGrant.method,
      headers: { 'Content-Type': ticket.contentType },
      body: chunk as unknown as BodyInit,
    })
    if (!response.ok) throw new Error(`${label}分片 ${partNumber} 上传失败`)
    await response.body?.cancel().catch(() => undefined)
  }
}
