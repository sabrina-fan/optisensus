import type { JmBenchmarkUploadTicket } from './jm-transcription-types.ts'
import { directGrant, invalidGrant, UploadPartError } from './upload-grant.ts'
import { sendUploadPart } from './upload-part.ts'
import { partBoundsOf } from './upload-stream.ts'

function checkRenewal(ticket: JmBenchmarkUploadTicket, renewed: JmBenchmarkUploadTicket) {
  if (
    renewed.uploadId !== ticket.uploadId ||
    renewed.contentType !== ticket.contentType ||
    renewed.partSizeBytes !== ticket.partSizeBytes ||
    renewed.partCount !== ticket.partCount ||
    renewed.byteSize !== ticket.byteSize
  )
    invalidGrant()
}

function uploadSlice(file: File, partSizeBytes: number, number: number) {
  const bounds = partBoundsOf(file.size, partSizeBytes, number)
  if (!bounds) invalidGrant()
  return file.slice(bounds.start, bounds.end)
}

export async function uploadJmParts(
  file: File,
  ticket: JmBenchmarkUploadTicket,
  renew: () => Promise<JmBenchmarkUploadTicket>,
  onProgress?: (completed: number, total: number) => void,
  options?: { verified: ReadonlySet<number> | undefined; signal: AbortSignal | undefined },
) {
  if (ticket.byteSize !== file.size) invalidGrant()
  const verified = options?.verified ?? new Set<number>()
  const signal = options?.signal
  const report = (count: number) => onProgress?.(count, ticket.partCount)
  let grant = ticket.uploadGrant
  async function send(number: number, part: Blob) {
    try {
      await sendUploadPart(grant, number, ticket.contentType, part)
    } catch (error) {
      // 只有旧代理的 PUT 拒绝可按原流程续签。直传失败交给用户处理。
      if (!(error instanceof UploadPartError) || error.code !== 'UPLOAD_FORBIDDEN' || directGrant(grant))
        throw error
      signal?.throwIfAborted()
      const renewed = await renew()
      signal?.throwIfAborted()
      checkRenewal(ticket, renewed)
      grant = renewed.uploadGrant
      await sendUploadPart(grant, number, ticket.contentType, part)
    }
  }
  let completed = verified.size
  if (completed) report(completed)
  for (let number = 1; number <= ticket.partCount; number++) {
    signal?.throwIfAborted()
    if (verified.has(number)) continue
    await send(number, uploadSlice(file, ticket.partSizeBytes, number))
    completed++
    report(completed)
  }
  signal?.throwIfAborted()
}
