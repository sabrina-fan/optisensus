import { Inject, Injectable } from '@nestjs/common'
import { completePlatformWrite, issuePlatformWriteGrant } from '../asset-preview-write-platform.js'
import { IdentityService } from '../identity.service.js'
import {
  PlatformAssetsClient,
  type PlatformCaller,
  type PlatformReadGrant,
  type PlatformVersion,
} from '../platform-assets.client.js'
import { resolveApiConfig } from '../platform-readiness.js'
import { readBoundedResponseBytes } from '../platform-upload.ts'
import { sha256Hex } from './canonical.ts'
import { PopostError } from './errors.ts'
import type { PlaybackView } from './views.ts'

const MAX_INPUT_BYTES = 128 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 60_000

export type PopostPlatformActor = { ownerNamespace: string; userId: string }

type DownloadErrorCode = 'POPOST_MEDIA_INVALID' | 'POPOST_SPEECH_FAILED'

function httpUrl(raw: string): string | undefined {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : undefined
  } catch {
    return undefined
  }
}

function platformFailure(message = '平台存储服务异常，请稍后重试'): PopostError {
  return new PopostError('POPOST_PLATFORM_FAILED', message)
}

async function fetchBytes(url: string, maxBytes: number): Promise<Buffer> {
  let response: Response
  try {
    response = await fetch(url, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch {
    throw platformFailure('平台存储读取失败')
  }
  const declared = Number(response.headers.get('content-length') ?? '0')
  if (!response.ok || (Number.isFinite(declared) && declared > maxBytes)) {
    await response.body?.cancel().catch(() => undefined)
    throw platformFailure('平台存储读取失败')
  }
  const bytes = await readBoundedResponseBytes(response, maxBytes)
  if (bytes === undefined) throw platformFailure('平台存储读取失败')
  return bytes
}

function validGrant(grant: PlatformReadGrant, versionId: string, purpose: string): boolean {
  return (
    grant.versionId === versionId &&
    grant.purpose === purpose &&
    grant.method === 'GET' &&
    grant.expiresAt.length > 0 &&
    httpUrl(grant.url) !== undefined
  )
}

function validOutputVersion(
  version: PlatformVersion,
  input: { digest: string; bytes: Buffer; contentType: string },
): boolean {
  return (
    version.versionId.length > 0 &&
    version.sha256 === input.digest &&
    version.byteSize === input.bytes.length &&
    version.contentType.toLowerCase() === input.contentType
  )
}

async function putBytes(url: string, bytes: Buffer, contentType: string): Promise<void> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: new Uint8Array(bytes),
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch {
    throw platformFailure('平台存储写入失败')
  }
  await response.body?.cancel().catch(() => undefined)
  if (!response.ok) throw platformFailure('平台存储写入失败')
}

async function wrapPlatform<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof PopostError) throw error
    throw platformFailure()
  }
}

function inputFailure(code: DownloadErrorCode, detail: string): PopostError {
  return new PopostError(code, detail)
}

@Injectable()
export class PopostPlatformService {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  private client(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  callerOf(actor: PopostPlatformActor): PlatformCaller {
    return { ownerNamespace: actor.ownerNamespace, actorId: actor.userId }
  }

  async downloadInput(
    caller: PlatformCaller,
    versionId: string,
    code: DownloadErrorCode,
  ): Promise<{ bytes: Buffer; version: PlatformVersion }> {
    let version: PlatformVersion
    let grant: PlatformReadGrant
    try {
      const platform = this.client()
      version = await platform.getVersion(caller, versionId)
      grant = await platform.issueReadGrant(caller, versionId, 'transfer')
    } catch {
      throw inputFailure(code, code === 'POPOST_MEDIA_INVALID' ? '素材版本不可用' : '合成音频版本不可用')
    }
    if (!validGrant(grant, versionId, 'transfer')) {
      throw inputFailure(code, code === 'POPOST_MEDIA_INVALID' ? '素材读取授权异常' : '合成音频读取授权异常')
    }
    let bytes: Buffer
    try {
      bytes = await fetchBytes(grant.url, MAX_INPUT_BYTES)
    } catch {
      throw inputFailure(code, code === 'POPOST_MEDIA_INVALID' ? '素材读取失败' : '合成音频读取失败')
    }
    if (bytes.length !== version.byteSize || sha256Hex(bytes) !== version.sha256) {
      throw inputFailure(code, code === 'POPOST_MEDIA_INVALID' ? '素材校验失败' : '合成音频校验失败')
    }
    return { bytes, version }
  }

  async uploadOutput(
    caller: PlatformCaller,
    bytes: Buffer,
    fileName: string,
    contentType: string,
    options: { retentionClass?: 'temp' | 'original' | 'result' } = {},
  ): Promise<{ version: PlatformVersion; fileName: string }> {
    return wrapPlatform(async () => {
      const digest = sha256Hex(bytes)
      const platform = this.client()
      const grant = await issuePlatformWriteGrant(platform, caller, {
        contentType,
        maxBytes: bytes.length,
        retentionClass: options.retentionClass ?? 'result',
      })
      const url = httpUrl(grant.url)
      if (
        !url ||
        grant.method !== 'PUT' ||
        grant.maxBytes !== bytes.length ||
        grant.contentType.toLowerCase() !== contentType
      ) {
        throw platformFailure('平台写入授权异常')
      }
      await putBytes(url, bytes, contentType)
      const completed = await completePlatformWrite(platform, caller, grant.writeId, {
        sha256: digest,
        fileName,
      })
      if (!validOutputVersion(completed.version, { digest, bytes, contentType })) {
        throw platformFailure('平台输出校验失败')
      }
      return { version: completed.version, fileName }
    })
  }

  async acquireHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    await wrapPlatform(() => this.client().acquireHold(caller, versionId, holderId))
  }

  async transferGrant(caller: PlatformCaller, versionId: string): Promise<PlatformReadGrant> {
    return wrapPlatform(async () => {
      const grant = await this.client().issueReadGrant(caller, versionId, 'transfer')
      if (!validGrant(grant, versionId, 'transfer')) throw platformFailure('平台下载授权异常')
      return grant
    })
  }

  async playback(caller: PlatformCaller, versionId: string): Promise<PlaybackView> {
    return wrapPlatform(async () => {
      const grant = await this.client().issueReadGrant(caller, versionId, 'preview')
      if (!validGrant(grant, versionId, 'preview')) throw platformFailure('平台播放授权异常')
      return {
        url: grant.url,
        method: grant.method,
        expiresAt: grant.expiresAt,
        purpose: grant.purpose,
        versionId: grant.versionId,
      }
    })
  }
}
