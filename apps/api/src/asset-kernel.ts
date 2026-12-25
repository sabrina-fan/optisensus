import { AccessDatabaseService } from './access-database.service.js'
import { AccessGuard } from './access-guard.js'
import {
  AccessError,
  accessFail,
  canWriteRole,
  isIdentifier,
  isWorkbenchKind,
  type AccessResult,
  type ParsedValue,
} from './access-policy.js'
import type {
  AccessStore,
  EntitlementRecord,
  MembershipRecord,
  ProjectSummary,
  WorkspaceRecord,
} from './access-store.js'
import { AssetDatabaseService } from './asset-database.service.js'
import type {
  AssetRecord,
  HoldOutboxRecord,
  ReferenceRecord,
  UploadIntentRecord,
  VersionLinkRecord,
} from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { assetView, referenceView, versionView, type AssetRoute } from './asset-views.js'
import { IdentityConfigError } from './identity-config.js'
import { IdentityService } from './identity.service.js'
import { PlatformMediaClient } from './mp-003-client.js'
import type { PlatformContext } from './mp-003-contract.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { platformRequestTimeoutMs, resolveApiConfig } from './platform-readiness.js'
import { createServiceToken } from './service-token.js'

export type AssetContext = {
  userId: string
  accessStore: AccessStore
  assetStore: AssetStore
  membership: MembershipRecord
  workspace: WorkspaceRecord
  entitlement: EntitlementRecord
  project: ProjectSummary
  platform: PlatformAssetsClient
}

export class AssetKernel {
  readonly guard = new AccessGuard()

  constructor(
    private readonly identity: IdentityService,
    private readonly accessDatabase: AccessDatabaseService,
    private readonly assetsDatabase: AssetDatabaseService,
  ) {}

  platformFor(): PlatformAssetsClient {
    const platform = resolveApiConfig(process.env).platform
    return new PlatformAssetsClient(platform, this.identity.serviceJwtConfig())
  }

  caller(context: AssetContext): { ownerNamespace: string; actorId: string } {
    return { ownerNamespace: context.entitlement.ownerNamespace, actorId: context.userId }
  }

  private serviceConfig() {
    const config = this.identity.serviceJwtConfig()
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
    return config
  }

  mediaPlatformFor(context: AssetContext): PlatformMediaClient {
    const config = this.serviceConfig()
    const platform = resolveApiConfig(process.env).platform
    const scopes = [...new Set([...config.scope.split(/\s+/u), 'media.execute', 'media.worker'])].filter(
      (scope) => scope.length > 0,
    )
    return new PlatformMediaClient({
      baseUrl: platform.baseUrl,
      timeoutMs: platformRequestTimeoutMs(platform),
      authorization: () =>
        createServiceToken(config, {
          ownerNamespace: context.entitlement.ownerNamespace,
          actorId: context.userId,
          scope: scopes.join(' '),
        }).token,
    })
  }

  mediaContextOf(context: AssetContext, traceId: string): PlatformContext {
    const config = this.serviceConfig()
    return {
      clientId: config.clientId,
      environment: config.environment ?? '',
      tenantId: config.tenantId,
      namespace: context.entitlement.ownerNamespace,
      actorId: context.userId,
      traceId,
    }
  }

  mediaTenantId(): string {
    return this.serviceConfig().tenantId
  }

  logFields(context: AssetContext, projectId: string): Record<string, unknown> {
    return {
      userId: context.userId,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
      projectId,
    }
  }

  denyWorkbench(action: string, reason: string, fields: Readonly<Record<string, unknown>>): never {
    return this.guard.deny(action, reason, fields, {
      code: 'WORKBENCH_FORBIDDEN',
      message: '无权访问该工作台',
    })
  }

  denyRole(context: AssetContext, action: string): never {
    return this.guard.deny(
      action,
      'role_forbidden',
      { userId: context.userId, workspaceId: context.workspace.id, workbench: context.entitlement.workbench },
      { code: 'ROLE_FORBIDDEN', message: '当前角色无权执行该操作' },
    )
  }

  denyAsset(
    context: AssetContext,
    action: string,
    reason: string,
    options: { code?: string; message?: string; status?: number; assetId?: string } = {},
  ): never {
    return this.guard.deny(
      action,
      reason,
      {
        ...this.logFields(context, context.project.id),
        ...(options.assetId ? { assetId: options.assetId } : {}),
      },
      {
        code: options.code ?? 'ASSET_FORBIDDEN',
        message: options.message ?? '素材不存在或无权访问',
        ...(options.status === undefined ? {} : { status: options.status }),
      },
    )
  }

  parseBody<T>(parsed: ParsedValue<T>, context: AssetContext, action: string): T {
    return this.guard.parseBody(parsed, action, this.logFields(context, context.project.id))
  }

  async requireProject(route: AssetRoute, action: string): Promise<AssetContext> {
    const session = await this.identity.requireWorkbenchSession(route.cookieHeader)
    const accessStore = await this.accessDatabase.store()
    const userId = session.user.id
    const fields = {
      userId,
      workspaceId: route.workspaceId,
      workbench: route.workbench,
      projectId: route.projectId,
    }
    const membership = isIdentifier(route.workspaceId)
      ? await accessStore.membershipFor(route.workspaceId, userId)
      : null
    if (!membership) this.denyWorkbench(action, 'membership_missing', fields)
    if (!isWorkbenchKind(route.workbench)) this.denyWorkbench(action, 'invalid_workbench', fields)
    const workspace = await accessStore.workspaceById(route.workspaceId)
    if (!workspace) this.denyWorkbench(action, 'workspace_missing', fields)
    const entitlement = await accessStore.entitlementFor(route.workspaceId, route.workbench)
    if (!entitlement) this.denyWorkbench(action, 'entitlement_missing', fields)
    if (!isIdentifier(route.projectId)) {
      return this.guard.deny(action, 'project_not_found_or_unowned', fields, {
        code: 'PROJECT_FORBIDDEN',
        message: '项目不存在或无权访问',
      })
    }
    const project = await accessStore.projectFor(
      workspace.id,
      entitlement.workbench,
      entitlement.ownerNamespace,
      route.projectId,
    )
    if (!project) {
      return this.guard.deny(action, 'project_not_found_or_unowned', fields, {
        code: 'PROJECT_FORBIDDEN',
        message: '项目不存在或无权访问',
      })
    }
    const assetStore = await this.assetsDatabase.store()
    return {
      userId,
      accessStore,
      assetStore,
      membership,
      workspace,
      entitlement,
      project,
      platform: this.platformFor(),
    }
  }

  requireWrite(context: AssetContext, action: string): void {
    if (!canWriteRole(context.membership.role)) this.denyRole(context, action)
  }

  async requireUploadIntent(
    context: AssetContext,
    uploadId: string,
    action: string,
  ): Promise<UploadIntentRecord> {
    if (!isIdentifier(uploadId)) {
      this.denyAsset(context, action, 'upload_id_invalid', {
        code: 'ASSET_UPLOAD_FORBIDDEN',
        message: '上传会话不存在或无权访问',
      })
    }
    const intent = await context.assetStore.uploadIntentFor(
      context.project.id,
      uploadId,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    if (!intent) {
      this.denyAsset(context, action, 'upload_not_found', {
        code: 'ASSET_UPLOAD_FORBIDDEN',
        message: '上传会话不存在或无权访问',
      })
    }
    return intent
  }

  async loadAsset(
    context: AssetContext,
    assetId: string,
    action: string,
    allowDeleted = false,
  ): Promise<AssetRecord> {
    if (!isIdentifier(assetId)) this.denyAsset(context, action, 'asset_id_invalid', { assetId })
    const asset = await context.assetStore.assetById(
      assetId,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    if (!asset || (!allowDeleted && asset.status !== 'active')) {
      this.denyAsset(context, action, 'asset_not_found_or_unavailable', { assetId })
    }
    return asset
  }

  async requireAssetAccess(
    context: AssetContext,
    asset: AssetRecord,
    action: string,
    requireActiveReference: boolean,
  ): Promise<ReferenceRecord | null> {
    const ref = await context.assetStore.referenceFor(
      context.project.id,
      asset.id,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    const ownerProject = asset.projectId === context.project.id
    const referenceAllowed =
      ref !== null && (requireActiveReference ? ref.state === 'active' : ref.state !== 'released')
    if (!ownerProject && !referenceAllowed) {
      this.denyAsset(context, action, 'asset_access_denied', { assetId: asset.id })
    }
    return ref
  }

  async assetLinks(context: AssetContext, assetId: string): Promise<VersionLinkRecord[]> {
    return context.assetStore.versionLinksForAsset(
      assetId,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
  }

  async registeredResponse(
    context: AssetContext,
    intent: UploadIntentRecord,
    expectedSha256?: string,
  ): Promise<AccessResult> {
    if (!intent.assetId || !intent.platformVersionId) {
      accessFail('ASSET_STATE_INCONSISTENT', '素材登记状态异常，请重试', 409, 'asset_state_inconsistent')
    }
    const asset = await context.assetStore.assetById(
      intent.assetId,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    const links = asset ? await this.assetLinks(context, asset.id) : []
    const versionLink = links.find((link) => link.platformVersionId === intent.platformVersionId) ?? null
    if (!asset || !versionLink) {
      accessFail('ASSET_STATE_INCONSISTENT', '素材登记状态异常，请重试', 409, 'asset_state_inconsistent')
    }
    if (expectedSha256 !== undefined && versionLink.sha256 !== expectedSha256) {
      accessFail('ASSET_DIGEST_MISMATCH', '对象摘要不匹配', 422, 'digest_mismatch_idempotent')
    }
    const reference = await context.assetStore.referenceFor(
      context.project.id,
      asset.id,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    return {
      status: 200,
      body: {
        status: 'ok',
        asset: assetView(asset, links, canWriteRole(context.membership.role)),
        version: versionView(versionLink),
        reference: reference === null ? null : referenceView(reference),
      },
    }
  }

  private async drainAcquire(context: AssetContext, row: HoldOutboxRecord): Promise<number> {
    const reference = await context.assetStore.referenceByHolder(
      row.holderId,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    if (!reference || reference.state !== 'pending_hold') {
      await context.assetStore.markOutboxDone(row.id)
      return 1
    }
    try {
      await context.platform.acquireHold(this.caller(context), row.platformVersionId, row.holderId)
      await context.assetStore.activatePendingReference({
        referenceId: reference.id,
        projectId: reference.projectId,
        assetId: reference.assetId,
        workspaceId: reference.workspaceId,
        ownerNamespace: reference.ownerNamespace,
      })
      await context.assetStore.markOutboxDone(row.id)
      return 1
    } catch (error) {
      if (!(error instanceof AccessError) || error.code !== 'ASSET_VERSION_UNAVAILABLE') throw error
      await context.assetStore.markPendingReselect({
        referenceId: reference.id,
        projectId: reference.projectId,
        assetId: reference.assetId,
        workspaceId: reference.workspaceId,
        ownerNamespace: reference.ownerNamespace,
      })
      await context.assetStore.markOutboxDone(row.id)
      return 1
    }
  }

  async drainOutbox(context: AssetContext): Promise<{ drained: number; pending: number }> {
    const rows = await context.assetStore.pendingOutbox(
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    let drained = 0
    let pending = 0
    for (const row of rows) {
      try {
        if (row.operation === 'acquire') {
          drained += await this.drainAcquire(context, row)
          continue
        }
        await context.platform.releaseHold(this.caller(context), row.platformVersionId, row.holderId)
        await context.assetStore.markOutboxDone(row.id)
        drained += 1
      } catch {
        await context.assetStore.markOutboxAttempt(row.id)
        pending += 1
      }
    }
    return { drained, pending }
  }
}
