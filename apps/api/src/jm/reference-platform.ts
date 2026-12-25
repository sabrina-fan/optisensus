import { createHash } from 'node:crypto'
import { accessFail } from '../access-policy.js'
import {
  completePlatformWrite,
  issuePlatformWriteGrant,
  type PlatformWriteGrant,
  type WriteGrantRequester,
} from '../asset-preview-write-platform.js'
import type { PlatformCaller, PlatformVersion } from '../platform-assets.client.js'

export type GeneratedVersionUpload = {
  versionId: string
  sha256: string
  byteSize: number
  fileName: string
  contentType: string
}

function grantUrlOf(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  return url
}

export function sha256HexOf(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function assertWriteGrant(grant: PlatformWriteGrant, contentType: string, byteLength: number): void {
  if (grant.method !== 'PUT' || grant.contentType !== contentType || grant.maxBytes < byteLength) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'reference_write_grant_mismatch')
  }
}

async function putGrantBytes(url: URL, contentType: string, bytes: Buffer): Promise<void> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: new Uint8Array(bytes),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
  }
  if (!response.ok) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
  }
}

function assertCompletedVersion(
  version: PlatformVersion,
  expected: { sha256: string; byteSize: number; contentType: string },
): void {
  if (
    version.status !== 'ready' ||
    version.sha256 !== expected.sha256 ||
    version.byteSize !== expected.byteSize ||
    version.contentType !== expected.contentType
  ) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'reference_write_mismatch')
  }
}

export async function uploadGeneratedVersion(input: {
  platform: WriteGrantRequester
  caller: PlatformCaller
  contentType: string
  fileName: string
  bytes: Buffer
  retentionClass?: 'temp' | 'original' | 'result'
}): Promise<GeneratedVersionUpload> {
  const { platform, caller, contentType, fileName, bytes } = input
  if (bytes.length === 0) {
    accessFail('PLATFORM_RESPONSE_INVALID', '生成的参考媒体为空', 502, 'reference_write_empty')
  }
  const grant = await issuePlatformWriteGrant(platform, caller, {
    contentType,
    maxBytes: bytes.length,
    retentionClass: input.retentionClass ?? 'result',
  })
  assertWriteGrant(grant, contentType, bytes.length)
  const url = grantUrlOf(grant.url)
  await putGrantBytes(url, contentType, bytes)
  const sha256 = sha256HexOf(bytes)
  const completed = await completePlatformWrite(platform, caller, grant.writeId, {
    sha256,
    fileName,
  })
  const version = completed.version
  assertCompletedVersion(version, { sha256, byteSize: bytes.length, contentType })
  return {
    versionId: version.versionId,
    sha256,
    byteSize: bytes.length,
    fileName: version.fileName,
    contentType: version.contentType,
  }
}
