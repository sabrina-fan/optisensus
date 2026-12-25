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
  fileBytes: Uint8Array,
  ticket: UploadPartTicket,
  label = '首段视频',
): Promise<void> {
  const separator = ticket.uploadGrant.url.includes('?') ? '&' : '?'
  for (let index = 0; index < ticket.partCount; index += 1) {
    const start = index * ticket.partSizeBytes
    const chunk = fileBytes.subarray(start, start + ticket.partSizeBytes)
    const response = await fetch(`${ticket.uploadGrant.url}${separator}partNumber=${index + 1}`, {
      method: ticket.uploadGrant.method,
      headers: { 'Content-Type': ticket.contentType },
      body: chunk as unknown as BodyInit,
    })
    if (!response.ok) throw new Error(`${label}分片 ${index + 1} 上传失败`)
  }
}
