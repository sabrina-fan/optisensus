import { SoundError } from './sound/errors.js'
import { SoundDatabaseService } from './sound-database.service.js'
import { SoundRenderService } from './sound-render.service.js'
import { bindBookSound, frozenBookSound } from './editor-delivery/book-audio.js'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { EditorDatabaseService } from './editor-database.service.js'
import { EditorDeliveryDatabaseService } from './editor-delivery-database.service.js'
import { EditorDeliveryPlatformService } from './editor-delivery-platform.service.js'
import type { EditorDeliveryStore } from './editor-delivery-store.js'
import {
  downloadHeadersOf,
  editorScopeOfDelivery,
  exportIdParam,
  genericMessageOf,
  itemIdParam,
  loadSnapshotAssets,
  newExportRecord,
  runExportItem,
  sha256Of,
  sourceTaskOf,
  type AssetLoadDeps,
  type ExportItemDeps,
} from './editor-delivery/export-run.js'
import { EditorDeliveryError } from './editor-delivery/errors.js'
import { parseEmptyBody, parseExportBody } from './editor-delivery/policy.js'
import {
  deliveryScopeOf,
  handoffScopeOf,
  withDeliveryScope,
  type DeliveryRoute,
  type DeliveryServiceScope,
} from './editor-delivery/service-support.js'
import type { ExportRecord, ExportItemRecord } from './editor-delivery/types.js'
import { exportItemViewOf, exportViewOf } from './editor-delivery/views.js'
import type { EditorSnapshot } from './editor/types.js'
import type { PlatformCaller } from './platform-assets.client.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

@Injectable()
export class EditorExportService {
  private readonly guard = new AccessGuard()

  @Inject(SoundDatabaseService) private readonly sounds!: SoundDatabaseService
  @Inject(SoundRenderService) private readonly mixes!: SoundRenderService

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(EditorDatabaseService) private readonly editorDatabase: EditorDatabaseService,
    @Inject(EditorDeliveryDatabaseService) private readonly database: EditorDeliveryDatabaseService,
    @Inject(AssetDatabaseService) private readonly assetDatabase: AssetDatabaseService,
    @Inject(EditorDeliveryPlatformService) private readonly platform: EditorDeliveryPlatformService,
  ) {}

  private accessOf() {
    return { workbench: this.workbench, guard: this.guard }
  }

  async createExport(route: DeliveryRoute, body: unknown): Promise<AccessResult> {
    return withDeliveryScope(this.accessOf(), route, 'create_project_export', true, (scope) =>
      this.createForScope(scope, body),
    )
  }

  async listExports(route: DeliveryRoute): Promise<AccessResult> {
    return withDeliveryScope(this.accessOf(), route, 'list_project_exports', false, async (scope) => {
      const store = await this.database.store()
      const records = await store.listExports(deliveryScopeOf(scope))
      return {
        status: 200,
        body: {
          status: 'ok',
          projectId: scope.projectId,
          exports: records.map(exportViewOf),
        },
      }
    })
  }

  async getExport(route: DeliveryRoute, rawExportId: string): Promise<AccessResult> {
    return withDeliveryScope(this.accessOf(), route, 'read_project_export', false, async (scope) => {
      const exportId = exportIdParam(rawExportId)
      const store = await this.database.store()
      const record = await store.findExport(deliveryScopeOf(scope), exportId)
      if (!record) throw new EditorDeliveryError('EXPORT_NOT_FOUND')
      return { status: 200, body: { status: 'ok', export: exportViewOf(record) } }
    })
  }

  async retryItem(
    route: DeliveryRoute,
    rawExportId: string,
    rawItemId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return withDeliveryScope(this.accessOf(), route, 'retry_project_export_item', true, (scope) =>
      this.retryForScope(scope, rawExportId, rawItemId, body),
    )
  }

  async downloadItem(route: DeliveryRoute, rawExportId: string, rawItemId: string): Promise<AccessResult> {
    return withDeliveryScope(this.accessOf(), route, 'download_project_export_item', false, (scope) =>
      this.downloadForScope(scope, rawExportId, rawItemId),
    )
  }

  private async createForScope(scope: DeliveryServiceScope, body: unknown): Promise<AccessResult> {
    const input = parseExportBody(body)
    const editorStore = await this.editorDatabase.store()
    const editorScope = editorScopeOfDelivery(scope)
    const target =
      input.revision === undefined
        ? await editorStore.findCurrent(editorScope)
        : await editorStore.findRevision(editorScope, input.revision)
    if (!target) {
      if (input.revision !== undefined) throw new EditorDeliveryError('EXPORT_REVISION_NOT_FOUND')
      throw new EditorDeliveryError('EXPORT_NOT_INITIALIZED')
    }
    const assets = await loadSnapshotAssets(await this.loadDepsOf(scope), target.snapshot)
    const store = await this.database.store()
    const handoff = await store.findHandoffByTarget(handoffScopeOf(scope), scope.projectId)
    const record = newExportRecord(scope, target, new Date().toISOString(), input.resolution, input.requestId)
    if (handoff?.sourceKind === 'book-draft')
      await bindBookSound(await this.sounds.store(), deliveryScopeOf(scope), record, handoff)
    const result = await store.createExport(record)
    if (!result.created)
      return {
        status: 200,
        body: { status: 'ok', export: exportViewOf(result.record) },
      }
    const deps = this.itemDepsOf(scope, store)
    const sourceTask = sourceTaskOf(handoff)
    for (const item of record.items) {
      await runExportItem(deps, {
        record,
        item,
        assets,
        ...(sourceTask === undefined ? {} : { sourceTask }),
      })
    }
    const refreshed = await store.findExport(deliveryScopeOf(scope), record.id)
    this.audit(scope, 'create_project_export', { exportId: record.id, revision: target.revision })
    return {
      status: 201,
      body: { status: 'ok', export: exportViewOf(refreshed ?? record) },
    }
  }

  private async retryForScope(
    scope: DeliveryServiceScope,
    rawExportId: string,
    rawItemId: string,
    body: unknown,
  ): Promise<AccessResult> {
    parseEmptyBody(body)
    const exportId = exportIdParam(rawExportId)
    const itemId = itemIdParam(rawItemId)
    const store = await this.database.store()
    const record = await store.findExport(deliveryScopeOf(scope), exportId)
    if (!record) throw new EditorDeliveryError('EXPORT_NOT_FOUND')
    const previous = record.items.find((candidate) => candidate.id === itemId)
    if (!previous) throw new EditorDeliveryError('EXPORT_ITEM_NOT_FOUND')
    if (previous.status === 'ready') throw new EditorDeliveryError('EXPORT_ITEM_ALREADY_READY')
    // 只有超出整轮下载、合成和上传窗口的遗留任务才允许重新接手。
    if (previous.status === 'pending' && Date.now() - Date.parse(previous.updatedAt) < 15 * 60_000)
      throw new EditorDeliveryError('EXPORT_ITEM_BUSY')
    const item = await store.updateExportItem(deliveryScopeOf(scope), exportId, itemId, {
      expected: previous,
      status: 'pending',
      errorCode: null,
      errorMessage: null,
      markAttempt: false,
    })
    if (!item) throw new EditorDeliveryError('EXPORT_ITEM_BUSY')
    const deps = this.itemDepsOf(scope, store)
    const assets = await this.loadAssetsForRetry(scope, store, item, record.snapshot)
    const handoff = await store.findHandoffByTarget(handoffScopeOf(scope), scope.projectId)
    const sourceTask = sourceTaskOf(handoff)
    const result = await runExportItem(deps, {
      record,
      item,
      assets,
      ...(sourceTask === undefined ? {} : { sourceTask }),
    })
    if (result.error) throw result.error
    const refreshed = await store.findExport(deliveryScopeOf(scope), exportId)
    const fallback: ExportRecord = {
      ...record,
      items: record.items.map((existing) => (existing.id === result.item.id ? result.item : existing)),
    }
    this.audit(scope, 'retry_project_export_item', {
      exportId,
      itemId,
      attemptCount: result.item.attemptCount,
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        item: exportItemViewOf(result.item),
        export: exportViewOf(refreshed ?? fallback),
      },
    }
  }

  private async loadAssetsForRetry(
    scope: DeliveryServiceScope,
    store: EditorDeliveryStore,
    item: ExportItemRecord,
    snapshot: EditorSnapshot,
  ): Promise<Map<string, Buffer>> {
    try {
      return await loadSnapshotAssets(await this.loadDepsOf(scope), snapshot)
    } catch (error) {
      const failure =
        error instanceof EditorDeliveryError ? error : new EditorDeliveryError('EXPORT_ASSET_MISSING')
      await store.updateExportItem(deliveryScopeOf(scope), item.exportId, item.id, {
        expected: item,
        status: 'failed',
        errorCode: failure.code,
        errorMessage: genericMessageOf(failure.code),
        markAttempt: true,
      })
      throw failure
    }
  }

  private async downloadForScope(
    scope: DeliveryServiceScope,
    rawExportId: string,
    rawItemId: string,
  ): Promise<AccessResult> {
    const exportId = exportIdParam(rawExportId)
    const itemId = itemIdParam(rawItemId)
    const store = await this.database.store()
    const record = await store.findExport(deliveryScopeOf(scope), exportId)
    if (!record) throw new EditorDeliveryError('EXPORT_NOT_FOUND')
    const item = record.items.find((candidate) => candidate.id === itemId)
    if (!item) throw new EditorDeliveryError('EXPORT_ITEM_NOT_FOUND')
    if (
      item.status !== 'ready' ||
      item.platformVersionId === null ||
      item.sha256 === null ||
      item.byteSize === null
    ) {
      throw new EditorDeliveryError('EXPORT_ITEM_NOT_READY')
    }
    if (item.kind === 'video') await this.authorizeBookAudio(scope, record)
    const bytes = await this.platform.downloadExport(this.callerOf(scope), item.platformVersionId)
    if (bytes.length !== item.byteSize || sha256Of(bytes) !== item.sha256) {
      throw new EditorDeliveryError('EXPORT_DOWNLOAD_FAILED')
    }
    this.audit(scope, 'download_project_export_item', {
      exportId,
      itemId,
      kind: item.kind,
      byteSize: item.byteSize,
    })
    return {
      status: 200,
      body: bytes,
      contentType: item.contentType,
      headers: downloadHeadersOf(item),
    }
  }

  private async authorizeBookAudio(scope: DeliveryServiceScope, record: ExportRecord) {
    if (record.snapshot.bookSound === undefined) return
    const sound = await frozenBookSound(await this.sounds.store(), deliveryScopeOf(scope), record)
    try {
      await this.mixes.authorizeInputs(scope, sound)
    } catch {
      throw new EditorDeliveryError('EXPORT_ASSET_MISSING')
    }
  }

  private callerOf(scope: DeliveryServiceScope): PlatformCaller {
    return this.platform.callerOf({ ownerNamespace: scope.ownerNamespace, userId: scope.userId })
  }

  private async loadDepsOf(scope: DeliveryServiceScope): Promise<AssetLoadDeps> {
    return {
      assets: await this.assetDatabase.store(),
      platform: this.platform,
      caller: this.callerOf(scope),
      scope: deliveryScopeOf(scope),
    }
  }

  private itemDepsOf(scope: DeliveryServiceScope, store: EditorDeliveryStore): ExportItemDeps {
    return {
      store,
      renderBookMix: async (record) => {
        const revision = await frozenBookSound(await this.sounds.store(), deliveryScopeOf(scope), record)
        try {
          return (await this.mixes.renderMix(scope, revision)).outputBytes
        } catch (error) {
          if (error instanceof SoundError && error.code === 'SOUND_ASSET_UNAVAILABLE')
            throw new EditorDeliveryError('EXPORT_ASSET_MISSING')
          throw error
        }
      },
      platform: this.platform,
      scope: deliveryScopeOf(scope),
      caller: this.callerOf(scope),
    }
  }

  private audit(
    scope: DeliveryServiceScope,
    action: string,
    fields: Readonly<Record<string, unknown>>,
  ): void {
    this.guard.log('editor-delivery.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      projectId: scope.projectId,
      ...fields,
    })
  }
}
