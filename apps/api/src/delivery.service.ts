import { Inject, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isIdentifier, type AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { DeliveryDatabaseService } from './delivery-database.service.js'
import type { DeliveryStore } from './delivery-store-types.js'
import {
  archiveView,
  DeliveryError,
  parseCreateArchiveBody,
  parseEmptyBody,
  parseListArchivesQuery,
  summaryView,
  type DeliveryArchiveRecord,
  type DeliveryArchiveView,
  type DeliveryErrorCode,
  type DeliveryItemRecord,
  type DeliveryScope,
  type DeliveryWorkbench,
} from './delivery/index.js'
import { requireArchiveRecord, reusedArchiveResult } from './delivery/archive-support.js'
import { DELIVERY_FAILURES, isUniqueViolation } from './delivery-failures.js'
import {
  existingFinalArchive,
  finalArchiveCreateInput,
  finalArchiveRequestHash,
  finalArchiveResult,
  type DeliveryFinalArchiveRequest,
  type DeliveryFinalArchiveResult,
} from './delivery/final-archive.js'
import {
  grantTargetItem,
  grantView,
  manifestItemMatches,
  readGrantExpiry,
  type GrantResult,
} from './delivery-grant-support.js'
import { uploadPendingItems, type PendingUploadOutcome } from './delivery-uploads.js'
import { projectCoverResult } from './delivery/project-cover.ts'
import { PopostDatabaseService } from './popost/database.service.ts'
import { IdentityService } from './identity.service.js'
import { PlatformAssetsClient, type PlatformCaller } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type DeliveryRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

type DeliveryContext = { scope: DeliveryScope; userId: string }

@Injectable()
export class DeliveryService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(DeliveryDatabaseService) private readonly database: DeliveryDatabaseService,
    @Inject(PopostDatabaseService) private readonly popost: PopostDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  private clock(): Date {
    return new Date()
  }

  private platformFor(): PlatformAssetsClient {
    const platform = resolveApiConfig(process.env).platform
    return new PlatformAssetsClient(platform, this.identity.serviceJwtConfig())
  }

  private caller(context: DeliveryContext): PlatformCaller {
    return { ownerNamespace: context.scope.ownerNamespace, actorId: context.userId }
  }

  private fields(context: DeliveryContext, archiveId?: string): Record<string, unknown> {
    return {
      userId: context.userId,
      workspaceId: context.scope.workspaceId,
      workbench: context.scope.workbench,
      projectId: context.scope.projectId,
      ...(archiveId === undefined ? {} : { archiveId }),
    }
  }

  private audit(
    context: DeliveryContext,
    action: string,
    archiveId: string,
    extra: Record<string, unknown> = {},
  ): void {
    this.guard.log('delivery.audit', {
      outcome: 'ok',
      action,
      ...this.fields(context, archiveId),
      ...extra,
    })
  }

  private async withScope<T extends AccessResult>(
    route: DeliveryRoute,
    action: string,
    writable: boolean,
    operation: (context: DeliveryContext) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeProjectScope({ ...route, action }, writable)
    const context: DeliveryContext = {
      userId: authorized.userId,
      scope: {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: authorized.workbench,
        projectId: authorized.project.id,
      },
    }
    try {
      return await operation(context)
    } catch (error) {
      if (!(error instanceof DeliveryError)) throw error
      const failure = DELIVERY_FAILURES[error.code]
      return this.guard.deny(
        action,
        'delivery_rule',
        { ...this.fields(context), code: error.code },
        { code: error.code, ...failure },
      )
    }
  }

  private parse<T>(
    parsed:
      | { ok: true; value: T }
      | {
          ok: false
          tampered: boolean
          code: DeliveryErrorCode
        },
    context: DeliveryContext,
    action: string,
  ): T {
    if (parsed.ok) return parsed.value
    const failure = DELIVERY_FAILURES[parsed.code]
    return this.guard.deny(
      action,
      parsed.tampered ? 'identity_tampering' : 'invalid_delivery_input',
      { ...this.fields(context), code: parsed.code },
      { code: parsed.code, ...failure },
    )
  }

  private deliveryDeps(context: DeliveryContext, store: DeliveryStore) {
    return {
      store,
      platform: this.platformFor(),
      caller: this.caller(context),
      scope: context.scope,
      now: () => this.clock(),
    }
  }

  private async runUpload(
    context: DeliveryContext,
    store: DeliveryStore,
    archive: DeliveryArchiveRecord,
    items: readonly DeliveryItemRecord[],
  ): Promise<PendingUploadOutcome> {
    return uploadPendingItems(this.deliveryDeps(context, store), archive, items)
  }

  async createArchive(route: DeliveryRoute, body: unknown): Promise<AccessResult> {
    const action = 'create_delivery_archive'
    return this.withScope(route, action, true, async (context) => {
      const now = this.clock()
      const input = this.parse(
        parseCreateArchiveBody(body, context.scope.workbench as DeliveryWorkbench, now),
        context,
        action,
      )
      const store = await this.database.store()
      if (input.archiveKey !== undefined) {
        const existing = await store.archiveByKey(input.archiveKey, context.scope)
        if (existing) return reusedArchiveResult(store, existing, input.requestHash, context.scope)
      }
      const archiveId = `arc_${randomUUID()}`
      let created: { archive: DeliveryArchiveRecord; items: DeliveryItemRecord[] }
      try {
        created = await store.createArchive({
          id: archiveId,
          scope: context.scope,
          archiveDate: input.archiveDate,
          ...(input.archiveKey === undefined ? {} : { archiveKey: input.archiveKey }),
          requestHash: input.requestHash,
          createdByUserId: context.userId,
          items: input.items.map((item, index) => ({
            ...item,
            id: `dit_${randomUUID()}_${index}`,
          })),
          now,
        })
      } catch (error) {
        if (input.archiveKey !== undefined && isUniqueViolation(error)) {
          const existing = await store.archiveByKey(input.archiveKey, context.scope)
          if (existing) return reusedArchiveResult(store, existing, input.requestHash, context.scope)
        }
        throw error
      }
      const outcome = await this.runUpload(context, store, created.archive, created.items)
      this.audit(context, action, outcome.archive.id, {
        status: outcome.archive.status,
        itemCount: outcome.items.length,
        attemptedCount: outcome.attemptedKeys.length,
      })
      return {
        status: 201,
        body: { status: 'ok', archive: archiveView(outcome.archive, outcome.items) },
      }
    })
  }

  async archiveFinalVersion(input: DeliveryFinalArchiveRequest): Promise<DeliveryFinalArchiveResult> {
    const context: DeliveryContext = { userId: input.userId, scope: input.scope }
    const store = await this.database.store()
    const existing = await existingFinalArchive(store, context.scope, input)
    if (existing) return existing
    const now = this.clock()
    const ids = { archiveId: `arc_${randomUUID()}`, itemId: `dit_${randomUUID()}` }
    const requestHash = finalArchiveRequestHash(input)
    let created: { archive: DeliveryArchiveRecord; items: DeliveryItemRecord[] }
    try {
      created = await store.createArchive(
        finalArchiveCreateInput(input, context.userId, ids, requestHash, now),
      )
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new DeliveryError('DELIVERY_ARCHIVE_CONFLICT', '归档请求与已有归档冲突')
      }
      throw error
    }
    const outcome = await this.runUpload(context, store, created.archive, created.items)
    this.audit(context, 'archive_jm_final_composition', outcome.archive.id, {
      status: outcome.archive.status,
      itemId: ids.itemId,
      itemKey: input.item.itemKey,
    })
    return finalArchiveResult(outcome.archive, ids.itemId, input.archiveKey)
  }

  async projectCover(route: DeliveryRoute): Promise<AccessResult> {
    return this.withScope(route, 'read_project_cover', false, async (context) =>
      projectCoverResult(this.deliveryDeps(context, await this.database.store()), async () => {
        if (context.scope.workbench !== 'ic') return undefined
        const store = await this.popost.store()
        return store.latestPreview({ ...context.scope, workbench: 'ic', ownerUserId: context.userId })
      }),
    )
  }

  async listArchives(route: DeliveryRoute, query: unknown): Promise<AccessResult> {
    const action = 'list_delivery_archives'
    return this.withScope(route, action, false, async (context) => {
      const input = this.parse(parseListArchivesQuery(query), context, action)
      const store = await this.database.store()
      const entries = await store.listArchives(context.scope, input.archiveDate)
      const archives = entries.map(({ archive, items }) => summaryView(archive, items))
      return {
        status: 200,
        body: { status: 'ok', date: input.archiveDate ?? null, archives },
      }
    })
  }

  async getArchive(route: DeliveryRoute, archiveId: string): Promise<AccessResult> {
    const action = 'read_delivery_archive'
    return this.withScope(route, action, false, async (context) => {
      const store = await this.database.store()
      const archive = await requireArchiveRecord(store, archiveId, context.scope)
      const items = await store.itemsFor(archive.id, context.scope)
      return { status: 200, body: { status: 'ok', archive: archiveView(archive, items) } }
    })
  }

  async getManifest(route: DeliveryRoute, archiveId: string): Promise<AccessResult> {
    const action = 'read_delivery_manifest'
    return this.withScope(route, action, false, async (context) => {
      const store = await this.database.store()
      const archive = await requireArchiveRecord(store, archiveId, context.scope)
      const items = await store.itemsFor(archive.id, context.scope)
      const view = archiveView(archive, items)
      if (view.manifest === null) {
        throw new DeliveryError('DELIVERY_ARCHIVE_INCOMPLETE', '交付归档尚未上传完成')
      }
      return {
        status: 200,
        body: { status: 'ok', manifest: view.manifest, manifestSha256: view.manifestSha256 },
      }
    })
  }

  async retryArchive(route: DeliveryRoute, archiveId: string, body: unknown): Promise<AccessResult> {
    const action = 'retry_delivery_archive'
    return this.withScope(route, action, true, async (context) => {
      void this.parse(parseEmptyBody(body), context, action)
      const store = await this.database.store()
      const archive = await requireArchiveRecord(store, archiveId, context.scope)
      const items = await store.itemsFor(archive.id, context.scope)
      const outcome = await this.runUpload(context, store, archive, items)
      this.audit(context, action, outcome.archive.id, {
        status: outcome.archive.status,
        attemptedItemKeys: outcome.attemptedKeys,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          archive: archiveView(outcome.archive, outcome.items),
          retriedItemKeys: outcome.attemptedKeys,
        },
      }
    })
  }

  private async grantTarget(
    store: DeliveryStore,
    context: DeliveryContext,
    archiveId: string,
    itemId: string,
  ): Promise<{ archive: DeliveryArchiveRecord; item: DeliveryItemRecord; view: DeliveryArchiveView }> {
    const archive = await requireArchiveRecord(store, archiveId, context.scope)
    const items = await store.itemsFor(archive.id, context.scope)
    const item = grantTargetItem(items, itemId)
    if (!item) throw new DeliveryError('DELIVERY_ITEM_NOT_FOUND', '交付项不存在')
    const view = archiveView(archive, items)
    if (view.manifest === null) {
      throw new DeliveryError('DELIVERY_ARCHIVE_INCOMPLETE', '交付归档尚未上传完成')
    }
    if (item.status !== 'uploaded' || item.platformVersionId === null) {
      throw new DeliveryError('DELIVERY_ARCHIVE_INCOMPLETE', '交付项尚未上传完成')
    }
    const manifestItem = view.manifest.items.find((entry) => entry.itemKey === item.itemKey)
    if (!manifestItemMatches(item, manifestItem)) {
      throw new DeliveryError('DELIVERY_STATE_INCONSISTENT', '交付清单与归档项不一致')
    }
    return { archive, item, view }
  }

  private async issueGrant(
    store: DeliveryStore,
    context: DeliveryContext,
    archive: DeliveryArchiveRecord,
    item: DeliveryItemRecord,
    renewedFromGrantId?: string,
  ): Promise<GrantResult> {
    const versionId = item.platformVersionId
    if (versionId === null) throw new DeliveryError('DELIVERY_ARCHIVE_INCOMPLETE', '交付项尚未上传完成')
    const grant = await this.platformFor().issueReadGrant(this.caller(context), versionId, 'transfer')
    const expiresAt = readGrantExpiry(grant, versionId)
    if (!expiresAt) throw new DeliveryError('DELIVERY_STATE_INCONSISTENT', '下载授权响应异常')
    const record = await store.createGrant({
      id: `dlg_${randomUUID()}`,
      archive,
      item,
      platformVersionId: versionId,
      expiresAt,
      createdByUserId: context.userId,
      ...(renewedFromGrantId === undefined ? {} : { renewedFromGrantId }),
      now: this.clock(),
    })
    return { record, url: grant.url, method: grant.method }
  }

  async issueDownloadGrant(
    route: DeliveryRoute,
    archiveId: string,
    itemId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'issue_delivery_download_grant'
    return this.withScope(route, action, false, async (context) => {
      void this.parse(parseEmptyBody(body), context, action)
      const store = await this.database.store()
      const { archive, item } = await this.grantTarget(store, context, archiveId, itemId)
      const grant = await this.issueGrant(store, context, archive, item)
      this.audit(context, action, archive.id, { itemId: item.id, grantId: grant.record.id })
      return { status: 201, body: { status: 'ok', grant: grantView(grant) } }
    })
  }

  async renewDownloadGrant(
    route: DeliveryRoute,
    archiveId: string,
    itemId: string,
    grantId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'renew_delivery_download_grant'
    return this.withScope(route, action, false, async (context) => {
      void this.parse(parseEmptyBody(body), context, action)
      const store = await this.database.store()
      const { archive, item } = await this.grantTarget(store, context, archiveId, itemId)
      const previous = isIdentifier(grantId)
        ? await store.grantById(archive.id, item.id, grantId, context.scope)
        : null
      if (!previous) throw new DeliveryError('DELIVERY_GRANT_NOT_FOUND', '下载授权不存在')
      if (previous.platformVersionId !== item.platformVersionId) {
        throw new DeliveryError('DELIVERY_STATE_INCONSISTENT', '下载授权与归档项不一致')
      }
      if (previous.expiresAt.getTime() > this.clock().getTime()) {
        throw new DeliveryError('DELIVERY_GRANT_ACTIVE', '下载授权尚未过期')
      }
      const grant = await this.issueGrant(store, context, archive, item, previous.id)
      this.audit(context, action, archive.id, {
        itemId: item.id,
        grantId: grant.record.id,
        renewedFromGrantId: previous.id,
      })
      return { status: 201, body: { status: 'ok', grant: grantView(grant) } }
    })
  }
}
