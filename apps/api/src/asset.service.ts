import { Inject, Injectable } from '@nestjs/common'
import { CanvasDatabaseService } from './canvas-database.service.js'
import { AccessDatabaseService } from './access-database.service.js'
import type { AccessResult } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { issueReadGrant } from './asset-grant.ops.js'
import { AssetKernel } from './asset-kernel.js'
import {
  cleanupPreviewProxy,
  ensurePreviewProxy,
  mapPreviewTimeOp,
  releasePreviewLease,
} from './asset-preview.ops.js'
import { deleteAsset, getAsset, listAssets, outboxReconcile, updateAsset } from './asset-library.ops.js'
import { attachReference, deleteReference, reconcileReference } from './asset-reference-attach.ops.js'
import { replaceAsset } from './asset-reference-replace.ops.js'
import { completeUpload, createUpload, getUpload, renewUploadGrant } from './asset-upload.ops.js'
import type { AssetRoute } from './asset-views.js'
import { IdentityService } from './identity.service.js'

export type { AssetRoute } from './asset-views.js'

@Injectable()
export class AssetService {
  private readonly kernel: AssetKernel
  @Inject(CanvasDatabaseService) private readonly canvases!: CanvasDatabaseService

  constructor(
    @Inject(IdentityService) identity: IdentityService,
    @Inject(AccessDatabaseService) accessDatabase: AccessDatabaseService,
    @Inject(AssetDatabaseService) assetsDatabase: AssetDatabaseService,
  ) {
    this.kernel = new AssetKernel(identity, accessDatabase, assetsDatabase)
  }

  createUpload(route: AssetRoute, body: unknown): Promise<AccessResult> {
    return createUpload(this.kernel, route, body)
  }

  getUpload(route: AssetRoute, uploadId: string): Promise<AccessResult> {
    return getUpload(this.kernel, route, uploadId)
  }

  renewUploadGrant(route: AssetRoute, uploadId: string): Promise<AccessResult> {
    return renewUploadGrant(this.kernel, route, uploadId)
  }

  completeUpload(route: AssetRoute, uploadId: string, body: unknown): Promise<AccessResult> {
    return completeUpload(this.kernel, route, uploadId, body)
  }

  listAssets(route: AssetRoute): Promise<AccessResult> {
    return listAssets(this.kernel, route)
  }

  getAsset(route: AssetRoute, assetId: string): Promise<AccessResult> {
    return getAsset(this.kernel, route, assetId)
  }

  updateAsset(route: AssetRoute, assetId: string, body: unknown): Promise<AccessResult> {
    return updateAsset(this.kernel, route, assetId, body)
  }

  deleteAsset(route: AssetRoute, assetId: string): Promise<AccessResult> {
    return deleteAsset(this.kernel, route, assetId)
  }

  attachReference(route: AssetRoute, assetId: string, body: unknown): Promise<AccessResult> {
    return attachReference(this.kernel, this.canvases, route, assetId, body)
  }

  deleteReference(route: AssetRoute, assetId: string, referenceId: string): Promise<AccessResult> {
    return deleteReference(this.kernel, route, assetId, referenceId)
  }

  reconcileReference(route: AssetRoute, assetId: string, referenceId: string): Promise<AccessResult> {
    return reconcileReference(this.kernel, this.canvases, route, assetId, referenceId)
  }

  replaceAsset(route: AssetRoute, assetId: string, body: unknown): Promise<AccessResult> {
    return replaceAsset(this.kernel, route, assetId, body, this.canvases)
  }

  outboxReconcile(route: AssetRoute): Promise<AccessResult> {
    return outboxReconcile(this.kernel, route)
  }

  issueReadGrant(
    route: AssetRoute,
    assetId: string,
    versionId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return issueReadGrant(this.kernel, route, assetId, versionId, body)
  }

  ensurePreviewProxy(
    route: AssetRoute,
    assetId: string,
    versionId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return ensurePreviewProxy(this.kernel, route, assetId, versionId, body)
  }

  mapPreviewTime(
    route: AssetRoute,
    assetId: string,
    versionId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return mapPreviewTimeOp(this.kernel, route, assetId, versionId, body)
  }

  releasePreviewLease(
    route: AssetRoute,
    assetId: string,
    versionId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return releasePreviewLease(this.kernel, route, assetId, versionId, body)
  }

  cleanupPreviewProxy(
    route: AssetRoute,
    assetId: string,
    versionId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return cleanupPreviewProxy(this.kernel, route, assetId, versionId, body)
  }
}
