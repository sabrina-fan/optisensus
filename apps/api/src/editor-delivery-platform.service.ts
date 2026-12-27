import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessError } from './access-policy.js'
import {
  completePlatformWrite,
  issuePlatformWriteGrant,
  type PlatformWriteGrant,
} from './asset-preview-write-platform.js'
import { EditorDeliveryError, type EditorDeliveryErrorCode } from './editor-delivery/errors.js'
import type { ExportUploadedVersion } from './editor-delivery/types.js'
import { IdentityService } from './identity.service.js'
import {
  PlatformAssetsClient,
  type PlatformCaller,
  type PlatformReadGrant,
  type PlatformVersion,
} from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { readBoundedResponseBytes } from './platform-upload.ts'

const DOWNLOAD_TIMEOUT_MS = 60_000
const UPLOAD_TIMEOUT_MS = 60_000
const MAX_EDITOR_ASSET_BYTES = 256 * 1024 * 1024
const MAX_EDITOR_EXPORT_BYTES = 256 * 1024 * 1024

export type PlatformActor = { ownerNamespace: string; userId: string }

function safeUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function normalizedType(value: string): string {
  return value.trim().toLowerCase()
}

function failure(code: EditorDeliveryErrorCode): EditorDeliveryError {
  return new EditorDeliveryError(code)
}

function mappedFailure(error: unknown, missingCode: EditorDeliveryErrorCode): EditorDeliveryError {
  if (error instanceof EditorDeliveryError) return error
  if (error instanceof AccessError) {
    if (error.code === 'PLATFORM_UNAVAILABLE' || error.code === 'PLATFORM_RESPONSE_INVALID') {
      return failure('DELIVERY_PLATFORM_UNAVAILABLE')
    }
    return failure(missingCode)
  }
  return failure(missingCode)
}

function readGrantValid(grant: PlatformReadGrant, versionId: string): boolean {
  return (
    grant.versionId === versionId &&
    grant.purpose === 'transfer' &&
    grant.method === 'GET' &&
    Date.parse(grant.expiresAt) > Date.now() &&
    safeUrl(grant.url) !== undefined
  )
}

function declaredTooLarge(response: Response, maxBytes: number): boolean {
  const declared = Number(response.headers.get('content-length') ?? '0')
  return Number.isFinite(declared) && declared > maxBytes
}

async function cancel(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined)
}

type ReadCheck = { contentType: string; signal: AbortSignal | undefined }

function matchesReadType(response: Response, check?: ReadCheck): boolean {
  if (!check) return true
  const mime = response.headers.get('content-type')?.split(';')[0] ?? ''
  return normalizedType(mime) === normalizedType(check.contentType)
}

async function fetchGranted(
  url: string,
  maxBytes: number,
  missingCode: EditorDeliveryErrorCode,
  check?: ReadCheck,
): Promise<Buffer> {
  let response: Response
  try {
    const timeout = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
    response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: check?.signal ? AbortSignal.any([timeout, check.signal]) : timeout,
    })
  } catch {
    throw failure(missingCode)
  }
  if (!response.ok || !matchesReadType(response, check) || declaredTooLarge(response, maxBytes)) {
    await cancel(response)
    throw failure(missingCode)
  }
  const bytes = await readBoundedResponseBytes(response, maxBytes)
  if (bytes === undefined) throw failure(missingCode)
  return bytes
}

function writeGrantValid(grant: PlatformWriteGrant, bytes: Buffer, contentType: string): boolean {
  return (
    grant.method === 'PUT' &&
    safeUrl(grant.url) !== undefined &&
    grant.maxBytes === bytes.length &&
    normalizedType(grant.contentType) === normalizedType(contentType) &&
    grant.expiresAt.length > 0
  )
}

function versionMatches(
  version: PlatformVersion,
  bytes: Buffer,
  sha256: string,
  contentType: string,
): boolean {
  return (
    version.versionId.length > 0 &&
    version.sha256 === sha256 &&
    version.byteSize === bytes.length &&
    normalizedType(version.contentType) === normalizedType(contentType)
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
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    })
  } catch {
    throw failure('EXPORT_UPLOAD_FAILED')
  }
  await cancel(response)
  if (!response.ok) throw failure('EXPORT_UPLOAD_FAILED')
}

@Injectable()
export class EditorDeliveryPlatformService {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  private client(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  callerOf(actor: PlatformActor): PlatformCaller {
    return { ownerNamespace: actor.ownerNamespace, actorId: actor.userId }
  }

  async downloadBytes(
    caller: PlatformCaller,
    versionId: string,
    missingCode: EditorDeliveryErrorCode,
    maxBytes = MAX_EDITOR_ASSET_BYTES,
    check?: ReadCheck,
  ): Promise<Buffer> {
    let grant: PlatformReadGrant
    try {
      grant = await this.client().issueReadGrant(caller, versionId, 'transfer')
    } catch (error) {
      throw mappedFailure(error, missingCode)
    }
    if (!readGrantValid(grant, versionId)) throw failure(missingCode)
    return fetchGranted(safeUrl(grant.url)!, maxBytes, missingCode, check)
  }

  async downloadExport(caller: PlatformCaller, versionId: string): Promise<Buffer> {
    return this.downloadBytes(caller, versionId, 'EXPORT_DOWNLOAD_FAILED', MAX_EDITOR_EXPORT_BYTES)
  }

  async uploadResult(input: {
    caller: PlatformCaller
    bytes: Buffer
    contentType: string
    fileName: string
    holderId: string
  }): Promise<ExportUploadedVersion> {
    const { caller, bytes, contentType, fileName, holderId } = input
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const client = this.client()
    let versionId: string
    try {
      const grant = await issuePlatformWriteGrant(client, caller, {
        contentType,
        maxBytes: bytes.length,
        retentionClass: 'result',
      })
      if (!writeGrantValid(grant, bytes, contentType)) throw failure('EXPORT_UPLOAD_FAILED')
      await putBytes(safeUrl(grant.url)!, bytes, contentType)
      const completed = await completePlatformWrite(client, caller, grant.writeId, {
        sha256,
        fileName,
      })
      if (!versionMatches(completed.version, bytes, sha256, contentType)) {
        throw failure('EXPORT_UPLOAD_FAILED')
      }
      versionId = completed.version.versionId
      await client.acquireHold(caller, versionId, holderId)
    } catch (error) {
      if (error instanceof EditorDeliveryError) throw error
      throw failure('EXPORT_UPLOAD_FAILED')
    }
    return { versionId, sha256, byteSize: bytes.length }
  }

  async acquireHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    await this.client().acquireHold(caller, versionId, holderId)
  }

  async releaseHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    await this.client().releaseHold(caller, versionId, holderId)
  }
}
