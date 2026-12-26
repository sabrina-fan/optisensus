import { createHash } from 'node:crypto'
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
import { ScriptVideoError } from './errors.ts'
import type { PlaybackView } from './views.ts'

const VIDEO_MP4 = 'video/mp4'
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 60_000

export type ScriptVideoPlatformActor = { ownerNamespace: string; userId: string }

function httpUrl(raw: string): string | undefined {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : undefined
  } catch {
    return undefined
  }
}

function platformFailure(message: string): ScriptVideoError {
  return new ScriptVideoError('SCRIPT_VIDEO_PLATFORM_FAILED', message)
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

function validVersion(version: PlatformVersion, digest: string, bytes: Buffer): boolean {
  return (
    version.versionId.length > 0 &&
    version.sha256 === digest &&
    version.byteSize === bytes.length &&
    version.contentType.toLowerCase() === VIDEO_MP4
  )
}

async function putBytes(url: string, bytes: Buffer): Promise<void> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': VIDEO_MP4 },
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

@Injectable()
export class ScriptVideoPlatformService {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  private client(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  callerOf(actor: ScriptVideoPlatformActor): PlatformCaller {
    return { ownerNamespace: actor.ownerNamespace, actorId: actor.userId }
  }

  async uploadOutput(
    caller: PlatformCaller,
    bytes: Buffer,
    fileName: string,
  ): Promise<{ version: PlatformVersion; fileName: string }> {
    const digest = createHash('sha256').update(bytes).digest('hex')
    const platform = this.client()
    const grant = await issuePlatformWriteGrant(platform, caller, {
      contentType: VIDEO_MP4,
      maxBytes: bytes.length,
      retentionClass: 'result',
    })
    const url = httpUrl(grant.url)
    if (!url || grant.method !== 'PUT' || grant.maxBytes !== bytes.length) {
      throw platformFailure('平台写入授权异常')
    }
    await putBytes(url, bytes)
    const completed = await completePlatformWrite(platform, caller, grant.writeId, {
      sha256: digest,
      fileName,
    })
    if (!validVersion(completed.version, digest, bytes)) throw platformFailure('平台输出校验失败')
    return { version: completed.version, fileName }
  }

  async acquireHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    await this.client().acquireHold(caller, versionId, holderId)
  }

  async downloadOutput(caller: PlatformCaller, versionId: string): Promise<Buffer> {
    const grant = await this.client().issueReadGrant(caller, versionId, 'transfer')
    if (!validGrant(grant, versionId, 'transfer')) throw platformFailure('平台读取授权异常')
    return fetchBytes(grant.url, MAX_OUTPUT_BYTES)
  }

  async playback(caller: PlatformCaller, versionId: string): Promise<PlaybackView> {
    const grant = await this.client().issueReadGrant(caller, versionId, 'preview')
    if (!validGrant(grant, versionId, 'preview')) throw platformFailure('平台播放授权异常')
    return {
      url: grant.url,
      method: grant.method,
      expiresAt: grant.expiresAt,
      purpose: grant.purpose,
      versionId: grant.versionId,
    }
  }
}
