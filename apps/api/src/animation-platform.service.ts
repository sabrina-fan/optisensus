import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import {
  completePlatformWrite,
  issuePlatformWriteGrant,
  type PlatformWriteGrant,
} from './asset-preview-write-platform.js'
import { ANIMATION_FAILURES, AnimationError, type AnimationErrorCode } from './animation/errors.js'
import type { AnimationScope } from './animation/types.js'
import { normalizedContentType } from './animation/values.js'
import { IdentityService } from './identity.service.js'
import {
  PlatformAssetsClient,
  type PlatformCaller,
  type PlatformReadGrant,
  type PlatformVersion,
} from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { readBoundedResponseBytes } from './platform-upload.ts'

const VIDEO_MP4 = 'video/mp4'
const DOWNLOAD_TIMEOUT_MS = 60_000
const UPLOAD_TIMEOUT_MS = 60_000
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024

export type AnimationPlayback = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export type AnimationUploadedOutput = {
  version: PlatformVersion
  fileName: string
}

export type AnimationActor = Pick<AnimationScope, 'ownerNamespace'> & { userId: string }

function safeUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function invalidPlatformResponse(): never {
  throw new AnimationError(
    'ANIMATION_PLATFORM_RESPONSE_INVALID',
    ANIMATION_FAILURES.ANIMATION_PLATFORM_RESPONSE_INVALID.message,
  )
}

function failureOf(code: AnimationErrorCode): AnimationError {
  return new AnimationError(code, ANIMATION_FAILURES[code].message)
}

async function cancelBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined)
}

function exceedsDeclared(response: Response, maxBytes: number): boolean {
  const declared = Number(response.headers.get('content-length') ?? '0')
  return Number.isFinite(declared) && declared > maxBytes
}

async function fetchGrantedBytes(
  url: string,
  maxBytes: number,
  errorCode: AnimationErrorCode,
): Promise<Buffer> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    })
  } catch {
    throw failureOf(errorCode)
  }
  if (!response.ok || exceedsDeclared(response, maxBytes)) {
    await cancelBody(response)
    throw failureOf(errorCode)
  }
  const bytes = await readBoundedResponseBytes(response, maxBytes)
  if (bytes === undefined) throw failureOf(errorCode)
  return bytes
}

function writeGrantValid(grant: PlatformWriteGrant, bytes: Buffer): boolean {
  const checks = [
    grant.method === 'PUT',
    safeUrl(grant.url) !== undefined,
    grant.maxBytes === bytes.length,
    normalizedContentType(grant.contentType) === VIDEO_MP4,
    grant.expiresAt.length > 0,
  ]
  return checks.every(Boolean)
}

async function putOutput(url: string, bytes: Buffer): Promise<void> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': VIDEO_MP4 },
      body: new Uint8Array(bytes),
      redirect: 'error',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    })
  } catch {
    throw failureOf('ANIMATION_OUTPUT_UPLOAD_FAILED')
  }
  await cancelBody(response)
  if (!response.ok) throw failureOf('ANIMATION_OUTPUT_UPLOAD_FAILED')
}

function versionMatches(version: PlatformVersion, sha256: string, bytes: Buffer): boolean {
  const checks = [
    version.versionId.length > 0,
    version.sha256 === sha256,
    version.byteSize === bytes.length,
    normalizedContentType(version.contentType) === VIDEO_MP4,
  ]
  return checks.every(Boolean)
}

function validReadGrant(grant: PlatformReadGrant, versionId: string, purpose: string): boolean {
  return (
    grant.versionId === versionId &&
    grant.purpose === purpose &&
    grant.method === 'GET' &&
    grant.expiresAt.length > 0 &&
    safeUrl(grant.url) !== undefined
  )
}

@Injectable()
export class AnimationPlatformService {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  private client(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  callerOf(actor: AnimationActor): PlatformCaller {
    return { ownerNamespace: actor.ownerNamespace, actorId: actor.userId }
  }

  async version(caller: PlatformCaller, versionId: string) {
    return this.client().getVersion(caller, versionId)
  }

  async downloadInput(caller: PlatformCaller, versionId: string, maxBytes: number): Promise<Buffer> {
    return this.downloadGranted(caller, versionId, 'transfer', maxBytes, 'ANIMATION_INPUT_DOWNLOAD_FAILED')
  }

  async downloadOutput(caller: PlatformCaller, versionId: string): Promise<Buffer> {
    return this.downloadGranted(
      caller,
      versionId,
      'transfer',
      MAX_OUTPUT_BYTES,
      'ANIMATION_OUTPUT_DOWNLOAD_FAILED',
    )
  }

  private async downloadGranted(
    caller: PlatformCaller,
    versionId: string,
    purpose: 'preview' | 'transfer',
    maxBytes: number,
    errorCode: 'ANIMATION_INPUT_DOWNLOAD_FAILED' | 'ANIMATION_OUTPUT_DOWNLOAD_FAILED',
  ): Promise<Buffer> {
    const grant = await this.client().issueReadGrant(caller, versionId, purpose)
    if (!validReadGrant(grant, versionId, purpose)) invalidPlatformResponse()
    const url = safeUrl(grant.url)
    if (!url) invalidPlatformResponse()
    return fetchGrantedBytes(url, maxBytes, errorCode)
  }

  async uploadOutput(
    caller: PlatformCaller,
    bytes: Buffer,
    fileName: string,
  ): Promise<AnimationUploadedOutput> {
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const platform = this.client()
    const grant = await issuePlatformWriteGrant(platform, caller, {
      contentType: VIDEO_MP4,
      maxBytes: bytes.length,
      retentionClass: 'result',
    })
    const url = safeUrl(grant.url)
    if (!url || !writeGrantValid(grant, bytes)) invalidPlatformResponse()
    await putOutput(url, bytes)
    const completed = await completePlatformWrite(platform, caller, grant.writeId, {
      sha256,
      fileName,
    })
    if (!versionMatches(completed.version, sha256, bytes)) {
      throw failureOf('ANIMATION_OUTPUT_VERSION_MISMATCH')
    }
    return { version: completed.version, fileName }
  }

  async acquireOutputHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    await this.client().acquireHold(caller, versionId, holderId)
  }

  async releaseOutputHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    await this.client().releaseHold(caller, versionId, holderId)
  }

  async playback(caller: PlatformCaller, versionId: string): Promise<AnimationPlayback> {
    const grant = await this.client().issueReadGrant(caller, versionId, 'preview')
    if (!validReadGrant(grant, versionId, 'preview')) invalidPlatformResponse()
    return {
      url: grant.url,
      method: grant.method,
      expiresAt: grant.expiresAt,
      purpose: grant.purpose,
      versionId: grant.versionId,
    }
  }
}
