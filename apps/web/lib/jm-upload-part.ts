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

export async function uploadJmParts(
  file: File,
  ticket: JmBenchmarkUploadTicket,
  renew: () => Promise<JmBenchmarkUploadTicket>,
  onProgress?: (completed: number, total: number) => void,
) {
  if (ticket.byteSize !== file.size) invalidGrant()
  let grant = ticket.uploadGrant
  for (let number = 1; number <= ticket.partCount; number++) {
    const bounds = partBoundsOf(file.size, ticket.partSizeBytes, number)
    if (!bounds) invalidGrant()
    const part = file.slice(bounds.start, bounds.end)
    try {
      await sendUploadPart(grant, number, ticket.contentType, part)
    } catch (error) {
      // 只有旧代理的 PUT 拒绝可按原流程续签。直传失败交给用户处理。
      if (!(error instanceof UploadPartError) || error.code !== 'UPLOAD_FORBIDDEN' || directGrant(grant))
        throw error
      const renewed = await renew()
      checkRenewal(ticket, renewed)
      grant = renewed.uploadGrant
      await sendUploadPart(grant, number, ticket.contentType, part)
    }
    onProgress?.(number, ticket.partCount)
  }
}
