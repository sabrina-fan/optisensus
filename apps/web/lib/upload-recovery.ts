import { asRecord } from './identity-client.ts'
import { UploadPartError } from './upload-grant.ts'
import { partBoundsOf, sha256OfBlob, sha256HexOf } from './upload-stream.ts'

function fingerprint(values: readonly (number | string)[]) {
  return sha256HexOf(new TextEncoder().encode(JSON.stringify(values)))
}

// 只保留本标签页每个上传入口最后一次未完成的会话。名称、文件和授权都不落盘。
export function uploadRecovery(scope: readonly string[]) {
  const key = 'cos-resume:' + fingerprint(scope)
  const enabled = scope.length > 0 && scope.every((value) => value.trim().length > 0)
  const identity = (file: File, sha256: string) => fingerprint([file.name, file.type, file.size, sha256])
  function current() {
    if (!enabled) return
    try {
      const item = asRecord(JSON.parse(sessionStorage.getItem(key) ?? 'null'))
      const uploadId = item?.uploadId
      if (typeof uploadId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(uploadId))
        return { uploadId, digest: item?.digest }
    } catch {
      // 隐私模式可能禁止访问会话存储。
    }
    return undefined
  }
  return {
    find(file: File, sha256: string) {
      const item = current()
      return item && item.digest === identity(file, sha256) ? item.uploadId : undefined
    },
    save(file: File, sha256: string, uploadId: string) {
      if (!enabled) return
      try {
        sessionStorage.setItem(key, JSON.stringify({ uploadId, digest: identity(file, sha256) }))
      } catch {
        // 存储不可用时仍可完成当前上传。
      }
    },
    clear(uploadId: string) {
      if (current()?.uploadId !== uploadId) return
      try {
        sessionStorage.removeItem(key)
      } catch {
        // 再选时仍须由服务端重新授权。
      }
    },
  }
}

function mismatch(): never {
  throw new UploadPartError('UPLOAD_PART_MISMATCH', '已上传的分片与所选文件不符，请检查原文件')
}

async function verifiedPart(file: File, partSizeBytes: number, entry: unknown) {
  const part = asRecord(entry)
  if (!part || typeof part.partNumber !== 'number') mismatch()
  const bounds = partBoundsOf(file.size, partSizeBytes, part.partNumber)
  if (!bounds || part.byteSize !== bounds.end - bounds.start) mismatch()
  if (part.sha256 !== (await sha256OfBlob(file.slice(bounds.start, bounds.end)))) mismatch()
  return part.partNumber
}

export async function verifiedPartNumbers(
  file: File,
  partSizeBytes: number,
  uploadedParts: unknown,
): Promise<ReadonlySet<number>> {
  if (!Array.isArray(uploadedParts) || !Number.isSafeInteger(partSizeBytes) || partSizeBytes < 1) mismatch()
  const verified = new Set<number>()
  for (const entry of uploadedParts) {
    const number = await verifiedPart(file, partSizeBytes, entry)
    if (verified.has(number)) mismatch()
    verified.add(number)
  }
  return verified
}
