import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

export function sha256HexOf(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes))
}

export async function sha256OfBlob(blob: Blob, chunkBytes = 1024 * 1024): Promise<string> {
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 1) throw new Error('SHA-256 分块大小非法')
  const hash = sha256.create()
  for (let offset = 0; offset < blob.size; offset += chunkBytes) {
    const part = await blob.slice(offset, Math.min(blob.size, offset + chunkBytes)).arrayBuffer()
    hash.update(new Uint8Array(part))
  }
  return bytesToHex(hash.digest())
}

export function totalPartCount(byteSize: number, partSizeBytes: number): number {
  if (!Number.isSafeInteger(byteSize) || byteSize < 0) throw new Error('文件大小非法')
  if (!Number.isSafeInteger(partSizeBytes) || partSizeBytes < 1) throw new Error('分片大小非法')
  return byteSize === 0 ? 0 : Math.ceil(byteSize / partSizeBytes)
}

export function partBoundsOf(
  byteSize: number,
  partSizeBytes: number,
  partNumber: number,
): { readonly start: number; readonly end: number } | undefined {
  const count = totalPartCount(byteSize, partSizeBytes)
  if (!Number.isSafeInteger(partNumber) || partNumber < 1 || partNumber > count) return undefined
  const start = (partNumber - 1) * partSizeBytes
  return { start, end: Math.min(byteSize, start + partSizeBytes) }
}
