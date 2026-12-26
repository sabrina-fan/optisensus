import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessError, accessFail } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { assetLibraryHolderId, referenceHolderId, type UploadIntentRecord } from './asset-records.js'
import { AssetStoreConflict, type AssetStore } from './asset-store.js'
import { normalizedContentType, sha256Hex, splitParts } from './book-gateway-support.js'
import { IdentityService } from './identity.service.js'
import { LibraryError } from './library/errors.js'
import type { LibraryAssetLink, LibraryScope } from './library/types.js'
import {
  PlatformAssetsClient,
  type PlatformCaller,
  type PlatformUpload,
  type PlatformVersion,
} from './platform-assets.client.js'
import { discardResponseBody, uploadGrantUrl, uploadPartPlanMatches } from './platform-upload.js'
import { platformRequestTimeoutMs, resolveApiConfig } from './platform-readiness.js'

export type LibraryGatewayContext = {
  scope: LibraryScope
  userId: string
}

export type LibrarySourceRecord = LibraryAssetLink & {
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
}

export type RegisterLibraryAssetInput = {
  context: LibraryGatewayContext
  bytes: Buffer
  fileName: string
  relativePath: string
  kind: 'video' | 'image'
  contentType: string
}

type RegisterVersionParams = {
  context: LibraryGatewayContext
  intent: UploadIntentRecord
  version: PlatformVersion
  input: RegisterLibraryAssetInput
  sha256: string
  byteSize: number
}

function uploadFailure(): never {
  throw new LibraryError('LIBRARY_UPLOAD_FAILED', '素材上传失败，请稍后重试')
}

@Injectable()
export class LibraryAssetGateway {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
  ) {}

  private platform(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private timeoutMs(): number {
    return platformRequestTimeoutMs(resolveApiConfig(process.env).platform)
  }

  private callerOf(context: LibraryGatewayContext): PlatformCaller {
    return { ownerNamespace: context.scope.ownerNamespace, actorId: context.userId }
  }

  private invalidUpload(): never {
    return accessFail(
      'PLATFORM_RESPONSE_INVALID',
      '中台响应异常，请稍后重试',
      502,
      'platform_upload_mismatch',
    )
  }

  private validateUpload(upload: PlatformUpload, input: RegisterLibraryAssetInput): void {
    const grant = upload.uploadGrant
    if (grant === undefined || grant.method !== 'PUT' || uploadGrantUrl(grant.url, 1) === undefined) {
      this.invalidUpload()
    }
    if (
      upload.fileName !== input.fileName ||
      normalizedContentType(upload.contentType) !== input.contentType
    ) {
      this.invalidUpload()
    }
    if (
      upload.byteSize !== input.bytes.length ||
      !uploadPartPlanMatches(input.bytes.length, upload.partSizeBytes, upload.partCount)
    ) {
      this.invalidUpload()
    }
  }

  private async putPart(url: string, partNumber: number, bytes: Buffer, contentType: string): Promise<void> {
    const target = uploadGrantUrl(url, partNumber)
    if (target === undefined) {
      throw new LibraryError('LIBRARY_UPLOAD_FAILED', '素材上传失败，请稍后重试')
    }
    let response: Response
    try {
      response = await fetch(target, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: bytes as unknown as BodyInit,
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs()),
      })
    } catch {
      throw new LibraryError('LIBRARY_UPLOAD_FAILED', '素材上传失败，请稍后重试')
    }
    await discardResponseBody(response)
    if (!response.ok) throw new LibraryError('LIBRARY_UPLOAD_FAILED', '素材上传失败，请稍后重试')
  }

  private async uploadParts(upload: PlatformUpload, input: RegisterLibraryAssetInput): Promise<void> {
    const grant = upload.uploadGrant
    if (!grant) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_missing')
    }
    const parts = splitParts(input.bytes, upload.partSizeBytes)
    if (parts.length !== upload.partCount) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_part_count_mismatch')
    }
    let index = 0
    for (const part of parts) {
      index += 1
      await this.putPart(grant.url, index, part, input.contentType)
    }
  }

  private async completeVersion(
    platform: PlatformAssetsClient,
    caller: PlatformCaller,
    uploadId: string,
    input: RegisterLibraryAssetInput,
    sha256: string,
  ): Promise<PlatformVersion> {
    const completed = await platform.completeUpload(caller, uploadId, {
      sha256,
      byteSize: input.bytes.length,
    })
    const version = completed.version
    const valid =
      version.status === 'ready' &&
      version.sha256 === sha256 &&
      version.byteSize === input.bytes.length &&
      version.fileName === input.fileName &&
      normalizedContentType(version.contentType) === input.contentType
    if (!valid) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_version_mismatch')
    }
    return version
  }

  private async acquireHolds(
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

  private async releaseHolds(
    platform: PlatformAssetsClient,
    caller: PlatformCaller,
    versionId: string,
    holderIds: readonly string[],
  ): Promise<void> {
    for (const holderId of [...holderIds].reverse()) {
      await platform.releaseHold(caller, versionId, holderId).catch(() => undefined)
    }
  }

  private async deleteIntent(
    assetStore: AssetStore,
    input: RegisterLibraryAssetInput,
    uploadId: string,
  ): Promise<void> {
    await assetStore
      .deletePendingUploadIntent({
        id: uploadId,
        workspaceId: input.context.scope.workspaceId,
        ownerNamespace: input.context.scope.ownerNamespace,
        projectId: input.context.scope.projectId,
      })
      .catch(() => undefined)
  }

  private async registerVersion(
    assetStore: AssetStore,
    platform: PlatformAssetsClient,
    caller: PlatformCaller,
    params: RegisterVersionParams,
  ): Promise<LibrarySourceRecord> {
    const { context, intent, version, input, sha256, byteSize } = params
    const assetId = `ast_${randomUUID()}`
    const linkId = `alv_${randomUUID()}`
    const referenceId = `ref_${randomUUID()}`
    const libraryHolder = assetLibraryHolderId(assetId)
    const referenceHolder = referenceHolderId(referenceId)
    let acquired: string[] = []
    try {
      acquired = await this.acquireHolds(platform, caller, version.versionId, [
        libraryHolder,
        referenceHolder,
      ])
      const created = await assetStore.createAssetComplete({
        uploadId: intent.id,
        workspaceId: context.scope.workspaceId,
        ownerNamespace: context.scope.ownerNamespace,
        projectId: context.scope.projectId,
        assetId,
        name: input.relativePath,
        category: input.kind,
        purpose: 'reference',
        linkId,
        platformVersionId: version.versionId,
        sha256,
        byteSize,
        contentType: input.contentType,
        fileName: input.fileName,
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
        contentType: input.contentType,
        fileName: input.fileName,
      }
    } catch (error) {
      await this.releaseHolds(platform, caller, version.versionId, acquired)
      await this.deleteIntent(assetStore, input, intent.id)
      throw this.mapRegistrationError(error)
    }
  }

  private mapRegistrationError(error: unknown): Error {
    if (error instanceof AccessError || error instanceof LibraryError) return error
    if (error instanceof AssetStoreConflict) {
      return new LibraryError('LIBRARY_UPLOAD_FAILED', '素材引用登记失败，请稍后重试')
    }
    return new LibraryError('LIBRARY_UPLOAD_FAILED', '素材引用登记失败，请稍后重试')
  }

  async registerAsset(rawInput: RegisterLibraryAssetInput): Promise<LibrarySourceRecord> {
    const input = { ...rawInput, context: { ...rawInput.context } }
    const assetStore = await this.assets.store()
    const platform = this.platform()
    const caller = this.callerOf(input.context)
    const sha256 = sha256Hex(input.bytes)
    const byteSize = input.bytes.length
    const upload = await platform.createUpload(caller, {
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize,
    })
    this.validateUpload(upload, input)
    const intent = await assetStore.createUploadIntent({
      id: upload.uploadId,
      workspaceId: input.context.scope.workspaceId,
      ownerNamespace: input.context.scope.ownerNamespace,
      projectId: input.context.scope.projectId,
      workbench: input.context.scope.workbench,
      createdByUserId: input.context.userId,
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize,
    })
    let version: PlatformVersion
    try {
      await this.uploadParts(upload, input)
      version = await this.completeVersion(platform, caller, upload.uploadId, input, sha256)
    } catch (error) {
      await this.deleteIntent(assetStore, input, upload.uploadId)
      if (error instanceof AccessError || error instanceof LibraryError) throw error
      throw uploadFailure()
    }
    return this.registerVersion(assetStore, platform, caller, {
      context: input.context,
      intent,
      version,
      input,
      sha256,
      byteSize,
    })
  }

  private async drainOutbox(
    assetStore: AssetStore,
    platform: PlatformAssetsClient,
    caller: PlatformCaller,
    context: LibraryGatewayContext,
  ): Promise<void> {
    const { workspaceId, ownerNamespace } = context.scope
    const rows = await assetStore.pendingOutbox(workspaceId, ownerNamespace)
    for (const row of rows) {
      try {
        await platform.releaseHold(caller, row.platformVersionId, row.holderId)
        await assetStore.markOutboxDone(row.id)
      } catch {
        await assetStore.markOutboxAttempt(row.id)
      }
    }
  }

  async discardSource(context: LibraryGatewayContext, source: LibrarySourceRecord): Promise<void> {
    const assetStore = await this.assets.store()
    const platform = this.platform()
    const caller = this.callerOf(context)
    const { workspaceId, ownerNamespace, projectId } = context.scope
    await assetStore.markAssetDeleted({
      workspaceId,
      ownerNamespace,
      assetId: source.assetId,
      expectedCurrentLinkId: source.versionLinkId,
      outboxId: `obx_${randomUUID()}`,
      platformVersionId: source.versionId,
      holderId: assetLibraryHolderId(source.assetId),
    })
    await assetStore.releaseReference({
      referenceId: source.referenceId,
      assetId: source.assetId,
      projectId,
      workspaceId,
      ownerNamespace,
      outboxId: `obx_${randomUUID()}`,
    })
    await this.drainOutbox(assetStore, platform, caller, context)
  }
}
