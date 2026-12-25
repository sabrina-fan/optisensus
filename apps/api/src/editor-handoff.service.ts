import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessError } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { referenceHolderId, type VersionLinkRecord } from './asset-records.js'
import type { EditorDeliveryStore } from './editor-delivery-store.js'
import type { AssetStore } from './asset-store.js'
import { EditorDatabaseService } from './editor-database.service.js'
import { EditorDeliveryDatabaseService } from './editor-delivery-database.service.js'
import { EditorDeliveryPlatformService } from './editor-delivery-platform.service.js'
import { EditorDeliveryError } from './editor-delivery/errors.js'
import { accessibleVersion } from './editor-delivery/asset-access.js'
import { parseHandoffBody } from './editor-delivery/policy.js'
import {
  handoffScopeOf,
  withDeliveryScope,
  type DeliveryRoute,
  type DeliveryServiceScope,
} from './editor-delivery/service-support.js'
import type { PlatformCaller } from './platform-assets.client.js'
import type { BookHandoffMetadata, HandoffInput, HandoffRecord } from './editor-delivery/types.js'
import { handoffViewOf } from './editor-delivery/views.js'
import { EditorError } from './editor/errors.js'
import { buildInitialSnapshot, revisionSummary } from './editor/timeline.js'
import type { EditorAssetRef, EditorRevisionRecord, EditorScope, EditorSnapshot } from './editor/types.js'
import { editorStateOf } from './editor/views.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

type SourceAsset = {
  link: VersionLinkRecord
  ref: EditorAssetRef
}

type HandoffRecords = {
  handoff: HandoffRecord
  editorRecord: EditorRevisionRecord
  referenceId: string
}

type HandoffCommit = {
  assets: AssetStore
  store: EditorDeliveryStore
  scope: DeliveryServiceScope
  input: HandoffInput
  source: SourceAsset
  records: HandoffRecords
  caller: PlatformCaller
  holderId: string
}

const PROJECT_NAME_SUFFIX = ' · 工程'

function kindOf(category: string, contentType: string): 'image' | 'video' | null {
  const normalized = contentType.toLowerCase()
  if (normalized.startsWith('image/') || category === 'image') return 'image'
  if (normalized.startsWith('video/') || category === 'video') return 'video'
  return null
}

async function accessibleSourceAsset(
  assets: AssetStore,
  scope: DeliveryServiceScope,
  input: HandoffInput,
): Promise<SourceAsset> {
  const found = await accessibleVersion(assets, scope, input.sourceAsset)
  if (!found) throw new EditorDeliveryError('HANDOFF_SOURCE_MISSING')
  const { asset, link } = found
  if (kindOf(asset.category, link.contentType) !== 'video') {
    throw new EditorDeliveryError('HANDOFF_SOURCE_UNSUPPORTED')
  }
  return {
    link,
    ref: {
      assetId: asset.id,
      versionId: link.platformVersionId,
      name: asset.name,
      kind: 'video',
      contentType: link.contentType,
      fileName: link.fileName,
      sha256: link.sha256,
      byteSize: link.byteSize,
    },
  }
}

function snapshotOf(input: HandoffInput, source: EditorAssetRef): EditorSnapshot {
  try {
    return buildInitialSnapshot(
      {
        width: input.width,
        height: input.height,
        fps: input.fps,
        frameCount: input.frameCount,
        subtitles: input.subtitles,
      },
      source,
    )
  } catch (error) {
    if (error instanceof EditorError) throw new EditorDeliveryError('DELIVERY_INVALID_INPUT', error.message)
    throw error
  }
}

function targetNameOf(input: HandoffInput): string {
  if (input.projectName !== undefined) return input.projectName
  const base = input.sourceTitle.slice(0, 200 - PROJECT_NAME_SUFFIX.length).trimEnd()
  return `${base}${PROJECT_NAME_SUFFIX}`
}

function editorScopeOfHandoff(handoff: HandoffRecord): EditorScope {
  return {
    workspaceId: handoff.workspaceId,
    ownerNamespace: handoff.ownerNamespace,
    workbench: handoff.workbench,
    projectId: handoff.targetProjectId,
  }
}

@Injectable()
export class EditorHandoffService {
  private readonly guard = new AccessGuard()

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

  async createHandoff(route: DeliveryRoute, body: unknown): Promise<AccessResult> {
    return withDeliveryScope(this.accessOf(), route, 'handoff_project_editor', true, (scope) =>
      this.createForScope(scope, body),
    )
  }

  async listHandoffs(route: DeliveryRoute): Promise<AccessResult> {
    return withDeliveryScope(this.accessOf(), route, 'list_project_handoffs', false, async (scope) => {
      const store = await this.database.store()
      const records = await store.listHandoffs(handoffScopeOf(scope), scope.projectId)
      return {
        status: 200,
        body: {
          status: 'ok',
          projectId: scope.projectId,
          handoffs: records.map((record) => handoffViewOf(record, scope.projectId)),
        },
      }
    })
  }

  private async createForScope(scope: DeliveryServiceScope, body: unknown): Promise<AccessResult> {
    const input = parseHandoffBody(body)
    const store = await this.database.store()
    const existing = await store.findHandoffBySource(handoffScopeOf(scope), {
      sourceKind: input.sourceKind,
      sourceId: input.sourceId,
      sourceVersion: input.sourceVersion,
    })
    if (existing) return this.resultOf(scope, existing, 200, true)
    const book = await this.bookMetadataOf(scope, input)
    const assets = await this.assetDatabase.store()
    const source = await accessibleSourceAsset(assets, scope, input)
    const records = this.recordsOf(scope, input, source.ref, book)
    const caller = this.platform.callerOf({ ownerNamespace: scope.ownerNamespace, userId: scope.userId })
    const holderId = referenceHolderId(records.referenceId)
    await this.acquireSourceHold(caller, source, holderId)
    const created = await store.createHandoffWithProject({
      handoff: records.handoff,
      editorRecord: records.editorRecord,
    })
    if (created.kind === 'reused') {
      await this.platform.releaseHold(caller, source.ref.versionId, holderId).catch(() => undefined)
      return this.resultOf(scope, created.handoff, 200, true)
    }
    await this.attachReference({
      assets,
      store,
      scope,
      input,
      source,
      records,
      caller,
      holderId,
    })
    return this.resultOf(scope, created.handoff, 201, false)
  }

  private async bookMetadataOf(
    scope: DeliveryServiceScope,
    input: HandoffInput,
  ): Promise<BookHandoffMetadata | undefined> {
    if (input.sourceKind !== 'book-draft') return undefined
    if (input.bookId === undefined) throw new EditorDeliveryError('HANDOFF_BOOK_NOT_FOUND')
    const book = await this.database.bookMetadata(scope, input.bookId)
    if (!book) throw new EditorDeliveryError('HANDOFF_BOOK_NOT_FOUND')
    return book
  }

  private recordsOf(
    scope: DeliveryServiceScope,
    input: HandoffInput,
    sourceRef: EditorAssetRef,
    book: BookHandoffMetadata | undefined,
  ): HandoffRecords {
    const snapshot = snapshotOf(input, sourceRef)
    const now = new Date().toISOString()
    const handoffId = `hof_${randomUUID()}`
    const targetProjectId = `prj_${randomUUID()}`
    const referenceId = `ref_${randomUUID()}`
    const targetEditorScope: EditorScope = {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: 'cy',
      projectId: targetProjectId,
    }
    const editorRecord: EditorRevisionRecord = {
      id: `edr_${randomUUID()}`,
      scope: targetEditorScope,
      revision: 0,
      snapshot,
      summary: revisionSummary(snapshot, {
        revision: 0,
        createdAt: now,
        createdByUserId: scope.userId,
      }),
      createdByUserId: scope.userId,
      createdAt: now,
    }
    const handoff: HandoffRecord = {
      id: handoffId,
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: 'cy',
      sourceKind: input.sourceKind,
      sourceId: input.sourceId,
      sourceVersion: input.sourceVersion,
      sourceTitle: input.sourceTitle,
      sourceProjectId: scope.projectId,
      sourceAsset: sourceRef,
      targetProjectId,
      targetProjectName: targetNameOf(input),
      metadata: { module: input.sourceKind, ...(book === undefined ? {} : { book }) },
      createdByUserId: scope.userId,
      createdAt: now,
    }
    return { handoff, editorRecord, referenceId }
  }

  private async attachReference(commit: HandoffCommit): Promise<void> {
    const { assets, store, scope, input, source, records, caller, holderId } = commit
    const targetProjectId = records.handoff.targetProjectId
    try {
      await assets.createReference({
        id: records.referenceId,
        assetId: source.ref.assetId,
        versionLinkId: source.link.id,
        platformVersionId: source.ref.versionId,
        projectId: targetProjectId,
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        holderId,
        state: 'active',
      })
    } catch {
      await store
        .deleteHandoffTarget(handoffScopeOf(scope), records.handoff.id, targetProjectId)
        .catch(() => undefined)
      await this.platform.releaseHold(caller, source.ref.versionId, holderId).catch(() => undefined)
      throw new EditorDeliveryError('HANDOFF_REFERENCE_FAILED')
    }
    this.audit(scope, 'handoff_project_editor', {
      handoffId: records.handoff.id,
      sourceKind: input.sourceKind,
      sourceId: input.sourceId,
      sourceVersion: input.sourceVersion,
      targetProjectId,
    })
  }

  private async acquireSourceHold(
    caller: ReturnType<EditorDeliveryPlatformService['callerOf']>,
    source: SourceAsset,
    holderId: string,
  ): Promise<void> {
    try {
      await this.platform.acquireHold(caller, source.ref.versionId, holderId)
    } catch (error) {
      if (error instanceof AccessError && error.code === 'ASSET_VERSION_UNAVAILABLE') {
        throw new EditorDeliveryError('HANDOFF_SOURCE_MISSING')
      }
      throw new EditorDeliveryError('DELIVERY_PLATFORM_UNAVAILABLE')
    }
  }

  private async resultOf(
    scope: DeliveryServiceScope,
    handoff: HandoffRecord,
    status: number,
    reused: boolean,
  ): Promise<AccessResult> {
    const editorStore = await this.editorDatabase.store()
    const records = await editorStore.listRevisions(editorScopeOfHandoff(handoff))
    return {
      status,
      body: {
        status: 'ok',
        reused,
        handoff: handoffViewOf(handoff, scope.projectId),
        project: {
          id: handoff.targetProjectId,
          name: handoff.targetProjectName,
          canWrite: scope.canWrite,
        },
        editor: editorStateOf(records),
      },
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
