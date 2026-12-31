import { creationTimeout } from './book-creation-control.js'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessError, accessFail } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { drainAssetOutboxRow } from './asset-outbox-drain.js'
import { assetLibraryHolderId, referenceHolderId, type UploadIntentRecord } from './asset-records.js'
import { AssetStoreConflict, type AssetStore } from './asset-store.js'
import {
  linkMatches,
  normalizedContentType,
  referenceMatches,
  sha256Hex,
  SOURCE_CONTENT_TYPE,
  sourceMismatch,
  sourceUnavailable,
  splitParts,
} from './book-gateway-support.js'
import { BookError } from './books/errors.js'
import type { BookScope, BookSourceRecord } from './books/types.js'
import { IdentityService } from './identity.service.js'
import {
  PlatformAssetsClient,
  type PlatformCaller,
  type PlatformReadGrant,
  type PlatformUpload,
  type PlatformVersion,
} from './platform-assets.client.js'
import {
  discardResponseBody,
  readBoundedResponseBytes,
  uploadGrantUrl,
  uploadPartPlanMatches,
} from './platform-upload.js'
import { platformRequestTimeoutMs, resolveApiConfig } from './platform-readiness.js'

export type BookGatewayContext = {
  scope: BookScope
  userId: string
  bookId: string
}

export type RegisterSourceInput = {
  context: BookGatewayContext
  bytes: Buffer
  fileName: string
  title: string
}

type RegisterVersionParams = {
  context: BookGatewayContext
  intent: UploadIntentRecord
  version: PlatformVersion
  sha256: string
  byteSize: number
  fileName: string
  title: string
}

async function acquireHolds(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  versionId: string,
  holderIds: readonly string[],
): Promise<string[]> {
  const acquired: string[] = []
  for (const holderId of holderIds) {
    await platform.acquireHold(caller, versionId, holderId)
    acquired.push(holderId)
  }
  return acquired
}

@Injectable()
export class BookAssetGateway {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
  ) {}

  private platform(): PlatformAssetsClient {
    const platform = resolveApiConfig(process.env).platform
    return new PlatformAssetsClient(platform, this.identity.serviceJwtConfig())
  }

  private timeoutMs(): number {
    return platformRequestTimeoutMs(resolveApiConfig(process.env).platform)
  }

  private callerOf(context: BookGatewayContext): PlatformCaller {
    return { ownerNamespace: context.scope.ownerNamespace, actorId: context.userId }
  }

  private validateUpload(upload: PlatformUpload, fileName: string, byteSize: number): void {
    const grant = upload.uploadGrant
    const invalid = (): never =>
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_upload_mismatch')
    if (grant === undefined || grant.method !== 'PUT' || uploadGrantUrl(grant.url, 1) === undefined) invalid()
    if (upload.fileName !== fileName || normalizedContentType(upload.contentType) !== SOURCE_CONTENT_TYPE)
      invalid()
    if (
      upload.byteSize !== byteSize ||
      !uploadPartPlanMatches(byteSize, upload.partSizeBytes, upload.partCount)
    )
      invalid()
  }

  private async uploadParts(upload: PlatformUpload, bytes: Buffer): Promise<void> {
    const grant = upload.uploadGrant
    if (!grant)
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_missing')
    const parts = splitParts(bytes, upload.partSizeBytes)
    if (parts.length !== upload.partCount) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_part_count_mismatch')
    }
    for (const [index, part] of parts.entries()) {
      await this.putPart(grant.url, index + 1, part)
    }
  }

  private async putPart(url: string, partNumber: number, bytes: Buffer): Promise<void> {
    const target = uploadGrantUrl(url, partNumber)
    if (target === undefined) {
      accessFail('PLATFORM_UPLOAD_FAILED', '素材上传失败，请稍后重试', 502, 'platform_part_upload_failed')
    }
    let response: Response
    try {
      response = await fetch(target, {
        method: 'PUT',
        headers: { 'Content-Type': SOURCE_CONTENT_TYPE },
        body: bytes as unknown as BodyInit,
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs()),
      })
    } catch {
      accessFail('PLATFORM_UPLOAD_FAILED', '素材上传失败，请稍后重试', 502, 'platform_part_upload_failed')
    }
    await discardResponseBody(response)
    if (!response.ok) {
      accessFail('PLATFORM_UPLOAD_FAILED', '素材上传失败，请稍后重试', 502, 'platform_part_upload_failed')
    }
  }

  private async completeVersion(
    platform: PlatformAssetsClient,
    caller: PlatformCaller,
    uploadId: string,
    expected: { sha256: string; byteSize: number; fileName: string },
  ): Promise<PlatformVersion> {
    const completed = await platform.completeUpload(caller, uploadId, {
      sha256: expected.sha256,
      byteSize: expected.byteSize,
    })
    const version = completed.version
    const valid =
      version.status === 'ready' &&
      version.sha256 === expected.sha256 &&
      version.byteSize === expected.byteSize &&
      version.fileName === expected.fileName &&
      normalizedContentType(version.contentType) === SOURCE_CONTENT_TYPE
    if (!valid) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_version_mismatch')
    }
    return version
  }

  private async registerVersion(
    assetStore: AssetStore,
    platform: PlatformAssetsClient,
    caller: PlatformCaller,
    params: RegisterVersionParams,
  ): Promise<BookSourceRecord> {
    const { context, intent, version, sha256, byteSize, fileName, title } = params
    const assetId = `ast_${randomUUID()}`
    const linkId = `alv_${randomUUID()}`
    const referenceId = `ref_${randomUUID()}`
    const referenceHolder = referenceHolderId(referenceId)
    const libraryHolder = assetLibraryHolderId(assetId)
    const versionId = version.versionId
    let acquired: string[] = []
    try {
      acquired = await acquireHolds(platform, caller, versionId, [libraryHolder, referenceHolder])
      const created = await assetStore.createAssetComplete({
        uploadId: intent.id,
        workspaceId: context.scope.workspaceId,
        ownerNamespace: context.scope.ownerNamespace,
        projectId: context.bookId,
        assetId,
        name: title,
        category: 'document',
        purpose: 'source',
        linkId,
        platformVersionId: version.versionId,
        sha256,
        byteSize,
        contentType: SOURCE_CONTENT_TYPE,
        fileName,
        referenceId,
        holderId: referenceHolder,
      })
      return {
        assetId: created.asset.id,
        versionLinkId: created.link.id,
        versionId: version.versionId,
        referenceId: created.reference.id,
        sha256,
        byteSize,
        contentType: SOURCE_CONTENT_TYPE,
        fileName,
      }
    } catch (error) {
      await this.releaseAcquired(platform, caller, versionId, acquired)
      await assetStore
        .deletePendingUploadIntent({
          id: intent.id,
          workspaceId: context.scope.workspaceId,
          ownerNamespace: context.scope.ownerNamespace,
          projectId: context.bookId,
        })
        .catch(() => undefined)
      throw this.mapRegistrationError(error)
    }
  }

  private mapRegistrationError(error: unknown): unknown {
    if (error instanceof AccessError || error instanceof BookError) return error
    if (error instanceof AssetStoreConflict) {
      return new BookError('BOOK_SOURCE_REGISTRATION_FAILED', '素材引用登记失败，请稍后重试。')
    }
    return new BookError('BOOK_SOURCE_REGISTRATION_FAILED', '素材引用登记失败，请稍后重试。')
  }

  private async releaseAcquired(
    platform: PlatformAssetsClient,
    caller: PlatformCaller,
    versionId: string | undefined,
    holderIds: readonly string[],
  ): Promise<void> {
    if (!versionId) return
    for (const holderId of [...holderIds].reverse()) {
      await platform.releaseHold(caller, versionId, holderId).catch(() => undefined)
    }
  }

  async registerSource(input: RegisterSourceInput): Promise<BookSourceRecord> {
    const assetStore = await this.assets.store()
    const platform = this.platform()
    const caller = this.callerOf(input.context)
    const sha256 = sha256Hex(input.bytes)
    const byteSize = input.bytes.length
    const upload = await platform.createUpload(caller, {
      fileName: input.fileName,
      contentType: SOURCE_CONTENT_TYPE,
      byteSize,
    })
    this.validateUpload(upload, input.fileName, byteSize)
    const intent = await assetStore.createUploadIntent({
      id: upload.uploadId,
      workspaceId: input.context.scope.workspaceId,
      ownerNamespace: input.context.scope.ownerNamespace,
      projectId: input.context.bookId,
      workbench: input.context.scope.workbench,
      createdByUserId: input.context.userId,
      fileName: input.fileName,
      contentType: SOURCE_CONTENT_TYPE,
      byteSize,
    })
    let version: PlatformVersion | undefined
    try {
      await this.uploadParts(upload, input.bytes)
      version = await this.completeVersion(platform, caller, upload.uploadId, {
        sha256,
        byteSize,
        fileName: input.fileName,
      })
    } catch (error) {
      await assetStore
        .deletePendingUploadIntent({
          id: upload.uploadId,
          workspaceId: input.context.scope.workspaceId,
          ownerNamespace: input.context.scope.ownerNamespace,
          projectId: input.context.bookId,
        })
        .catch(() => undefined)
      throw this.mapRegistrationError(error)
    }
    return this.registerVersion(assetStore, platform, caller, {
      context: input.context,
      intent,
      version,
      sha256,
      byteSize,
      fileName: input.fileName,
      title: input.title,
    })
  }

  private async verifyAssetRelations(
    assetStore: AssetStore,
    context: BookGatewayContext,
    source: BookSourceRecord,
  ): Promise<void> {
    const { workspaceId, ownerNamespace } = context.scope
    const reference = await assetStore.referenceFor(
      context.bookId,
      source.assetId,
      workspaceId,
      ownerNamespace,
    )
    if (!referenceMatches(reference, source)) sourceMismatch()
    const links = await assetStore.versionLinksForAsset(source.assetId, workspaceId, ownerNamespace)
    const link = links.find((entry) => entry.id === source.versionLinkId)
    if (!linkMatches(link, source)) sourceMismatch()
  }

  private mapSourceAccessError(error: unknown): never {
    if (error instanceof AccessError) {
      const mismatchCodes = ['ASSET_VERSION_UNAVAILABLE', 'RESOURCE_ACCESS_DENIED', 'GRANT_DENIED']
      if (mismatchCodes.includes(error.code)) sourceMismatch()
      throw error
    }
    return sourceUnavailable()
  }

  private async fetchSourceBytes(url: string, source: BookSourceRecord): Promise<Buffer> {
    let response: Response
    try {
      response = await fetch(url, {
        method: 'GET',
        redirect: 'error',
        signal: creationTimeout(this.timeoutMs()),
      })
    } catch {
      return sourceUnavailable()
    }
    if (!response.ok) {
      await discardResponseBody(response)
      if (response.status === 403 || response.status === 404 || response.status === 409) {
        sourceMismatch()
      }
      return sourceUnavailable()
    }
    const bytes = await readBoundedResponseBytes(response, Math.max(1, source.byteSize))
    if (bytes === undefined) return sourceMismatch()
    if (bytes.length !== source.byteSize || sha256Hex(bytes) !== source.sha256) sourceMismatch()
    return bytes
  }

  async readSource(context: BookGatewayContext, source: BookSourceRecord): Promise<Buffer> {
    const assetStore = await this.assets.store()
    await this.verifyAssetRelations(assetStore, context, source)
    const platform = this.platform()
    const caller = this.callerOf(context)
    let version: PlatformVersion
    try {
      version = await platform.getVersion(caller, source.versionId)
    } catch (error) {
      this.mapSourceAccessError(error)
    }
    const versionValid =
      version.versionId === source.versionId &&
      version.status === 'ready' &&
      version.sha256 === source.sha256 &&
      version.byteSize === source.byteSize &&
      normalizedContentType(version.contentType) === normalizedContentType(source.contentType)
    if (!versionValid) sourceMismatch()
    let grant: PlatformReadGrant
    try {
      grant = await platform.issueReadGrant(caller, source.versionId, 'preview')
    } catch (error) {
      this.mapSourceAccessError(error)
    }
    if (grant.versionId !== source.versionId || grant.method !== 'GET') sourceMismatch()
    return this.fetchSourceBytes(grant.url, source)
  }

  async discardSource(context: BookGatewayContext, source: BookSourceRecord): Promise<void> {
    const assetStore = await this.assets.store()
    const platform = this.platform()
    const caller = this.callerOf(context)
    const { workspaceId, ownerNamespace } = context.scope
    const deleted = await assetStore.markAssetDeleted({
      workspaceId,
      ownerNamespace,
      assetId: source.assetId,
      expectedCurrentLinkId: source.versionLinkId,
      outboxId: `obx_${randomUUID()}`,
      platformVersionId: source.versionId,
      holderId: assetLibraryHolderId(source.assetId),
    })
    const released = await assetStore.releaseReference({
      referenceId: source.referenceId,
      assetId: source.assetId,
      projectId: context.bookId,
      workspaceId,
      ownerNamespace,
      outboxId: `obx_${randomUUID()}`,
    })
    const owner = `book-discard:${randomUUID()}`
    const deps = { assetStore, platform, caller, ...context.scope }
    for (const target of [deleted?.outbox, released?.outbox]) {
      if (!target) continue
      const now = new Date()
      const expiresAt = new Date(now.getTime() + this.timeoutMs() + 30_000)
      const { id, holderId } = target
      const platformVersionId = source.versionId
      const row = await assetStore.claimOutboxLease(id, owner, now, expiresAt, {
        where: { workspaceId, ownerNamespace, operation: 'release', platformVersionId, holderId },
      })
      if (!row) continue
      try {
        await drainAssetOutboxRow(deps, row)
      } finally {
        await assetStore.releaseOutboxLease(row.id, owner, row.leaseToken).catch(() => undefined)
      }
    }
  }
}
