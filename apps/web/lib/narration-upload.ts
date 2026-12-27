import { sendUploadPart } from './upload-part.ts'
import { partBoundsOf, totalPartCount } from './upload-stream.ts'

export type UploadPartTicket = {
  partSizeBytes: number
  partCount: number
  uploadGrant: { url: string; method: string; expiresAt?: string }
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
  for (let index = 0; index < ticket.partCount; index += 1) {
    const partNumber = index + 1
    const bounds = partBoundsOf(byteSize, ticket.partSizeBytes, partNumber)
    if (bounds === undefined) throw new Error(`${label}上传会话异常`)
    const chunk =
      source instanceof Blob
        ? source.slice(bounds.start, bounds.end)
        : source.subarray(bounds.start, bounds.end)
    await sendUploadPart(ticket.uploadGrant, partNumber, ticket.contentType, chunk)
  }
}
