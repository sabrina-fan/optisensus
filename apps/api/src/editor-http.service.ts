import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AssetDatabaseService } from './asset-database.service.js'
import type { AssetRecord, VersionLinkRecord } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { EditorDeliveryPlatformService } from './editor-delivery-platform.service.js'
import { verifyEditorMedia } from './editor-write-media.js'
import { EditorDatabaseService } from './editor-database.service.js'
import { EditorError } from './editor/errors.js'
import { pauseTrimStateOf } from './editor/pause-state.js'
import { parseInitEditorBody, parseSaveEditorBody, type EditorParseResult } from './editor/policy.js'
import type { EditorStore } from './editor-store.js'
import {
  buildInitialSnapshot,
  buildRevisionSnapshot,
  editorAssetKey,
  revisionSummary,
} from './editor/timeline.js'
import type {
  EditorAssetKind,
  EditorAssetRef,
  EditorRevisionRecord,
  EditorRevisionSummary,
  EditorScope,
  EditorSnapshot,
  InitEditorInput,
  ReplacementInput,
  SaveEditorInput,
} from './editor/types.js'
import { editorDetailOf, editorStateOf } from './editor/views.js'
import type { EditorRoute } from './editor-http-support.js'
import { editorFailureByCode, editorScopeOf, staleRevisionError } from './editor-http-support.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

type ServiceScope = AuthorizedWorkbenchScope & {
  workbench: 'cy'
  projectId: string
  projectVersion: number
}

type AssetTarget = { assetId: string; versionId: string }

function inputOf<T>(parsed: EditorParseResult<T>): T {
  if (parsed.ok) return parsed.value
  throw new EditorError('EDITOR_INVALID_INPUT', '请求参数不合法')
}

function revisionParam(value: string): number {
  if (!/^\d{1,9}$/u.test(value)) throw new EditorError('EDITOR_INVALID_INPUT', '修订编号不合法')
  const revision = Number(value)
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new EditorError('EDITOR_INVALID_INPUT', '修订编号不合法')
  }
  return revision
}

function assertProjectVersion(expected: number | undefined, scope: ServiceScope): void {
  if (expected !== undefined && expected !== scope.projectVersion) {
    throw new EditorError('EDITOR_PROJECT_STALE', '工程版本已变化，请重新加载后修改。')
  }
}

function kindOf(category: string, contentType: string): EditorAssetKind | null {
  const normalized = contentType.toLowerCase()
  if (normalized.startsWith('image/') || category === 'image') return 'image'
  if (normalized.startsWith('video/') || category === 'video') return 'video'
  return null
}

async function accessibleAsset(
  assets: AssetStore,
  scope: ServiceScope,
  { assetId, versionId }: AssetTarget,
): Promise<AssetRecord> {
  const asset = await assets.assetById(assetId, scope.workspaceId, scope.ownerNamespace)
  if (!asset || asset.status !== 'active') {
    throw new EditorError('EDITOR_ASSET_UNAVAILABLE', '素材不存在或无权访问')
  }
  if (asset.projectId === scope.projectId) return asset
  const reference = await assets.referenceFor(
    scope.projectId,
    asset.id,
    scope.workspaceId,
    scope.ownerNamespace,
  )
  if (!reference || reference.state !== 'active' || reference.platformVersionId !== versionId) {
    throw new EditorError('EDITOR_ASSET_UNAVAILABLE', '素材不存在或无权访问')
  }
  return asset
}

async function assetVersionLink(
  assets: AssetStore,
  scope: ServiceScope,
  asset: AssetRecord,
  versionId: string,
): Promise<VersionLinkRecord> {
  const link = await assets.versionLinkByPlatformId(versionId, scope.workspaceId, scope.ownerNamespace)
  if (!link || link.assetId !== asset.id) {
    throw new EditorError('EDITOR_ASSET_VERSION_UNAVAILABLE', '素材版本不存在或无权访问')
  }
  return link
}

async function resolveAssetRef(
  assets: AssetStore,
  scope: ServiceScope,
  target: AssetTarget,
): Promise<EditorAssetRef> {
  const asset = await accessibleAsset(assets, scope, target)
  const link = await assetVersionLink(assets, scope, asset, target.versionId)
  const kind = kindOf(asset.category, link.contentType)
  if (!kind) throw new EditorError('EDITOR_ASSET_UNSUPPORTED', '仅支持图片或视频素材。')
  return {
    assetId: asset.id,
    versionId: link.platformVersionId,
    name: asset.name,
    kind,
    contentType: link.contentType,
    fileName: link.fileName,
    sha256: link.sha256,
    byteSize: link.byteSize,
  }
}

function targetKey(target: AssetTarget): string {
  return `${target.assetId}\u0000${target.versionId}`
}

async function resolveReplacementAssets(
  assets: AssetStore,
  scope: ServiceScope,
  replacements: readonly ReplacementInput[],
): Promise<Map<string, EditorAssetRef>> {
  const resolved = new Map<string, Promise<EditorAssetRef>>()
  for (const replacement of replacements) {
    const key = targetKey(replacement)
    if (!resolved.has(key)) {
      resolved.set(key, resolveAssetRef(assets, scope, replacement))
    }
  }
  const result = new Map<string, EditorAssetRef>()
  for (const ref of await Promise.all(resolved.values())) {
    result.set(editorAssetKey(ref.assetId, ref.versionId), ref)
  }
  return result
}

function initialRecord(
  scope: EditorScope,
  snapshot: EditorSnapshot,
  userId: string,
  createdAt: string,
): EditorRevisionRecord {
  const summary: EditorRevisionSummary = revisionSummary(snapshot, {
    revision: 0,
    createdAt,
    createdByUserId: userId,
  })
  return {
    id: `edr_${randomUUID()}`,
    scope,
    revision: 0,
    snapshot,
    summary,
    createdByUserId: userId,
    createdAt,
  }
}

function revisionRecord(
  scope: EditorScope,
  revision: number,
  snapshot: EditorSnapshot,
  userId: string,
  createdAt: string,
): EditorRevisionRecord {
  const summary: EditorRevisionSummary = revisionSummary(snapshot, {
    revision,
    createdAt,
    createdByUserId: userId,
  })
  return {
    id: `edr_${randomUUID()}`,
    scope,
    revision,
    snapshot,
    summary,
    createdByUserId: userId,
    createdAt,
  }
}

@Injectable()
export class EditorService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(EditorDeliveryPlatformService) private readonly platform: EditorDeliveryPlatformService,
    @Inject(EditorDatabaseService) private readonly database: EditorDatabaseService,
    @Inject(AssetDatabaseService) private readonly assetDatabase: AssetDatabaseService,
  ) {}

  async getEditor(route: EditorRoute): Promise<AccessResult> {
    return this.withScope(route, 'read_project_editor', false, async (scope) => {
      const store = await this.database.store()
      const records = await store.listRevisions(editorScopeOf(scope))
      return {
        status: 200,
        body: { status: 'ok', projectVersion: scope.projectVersion, editor: editorStateOf(records) },
      }
    })
  }

  async getRevision(route: EditorRoute, rawRevision: string): Promise<AccessResult> {
    return this.withScope(route, 'read_project_editor', false, async (scope) => {
      const revision = revisionParam(rawRevision)
      const store = await this.database.store()
      const record = await store.findRevision(editorScopeOf(scope), revision)
      if (!record) {
        throw new EditorError('EDITOR_REVISION_NOT_FOUND', '工程修订不存在或无权访问')
      }
      return { status: 200, body: { status: 'ok', detail: editorDetailOf(record) } }
    })
  }

  async initEditor(route: EditorRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'initialize_project_editor', true, async (scope) => {
      const input: InitEditorInput = inputOf(parseInitEditorBody(body))
      assertProjectVersion(input.projectVersion, scope)
      const store = await this.database.store()
      const existing = await store.findCurrent(editorScopeOf(scope))
      if (existing) {
        throw new EditorError('EDITOR_ALREADY_INITIALIZED', '工程时间线已初始化。')
      }
      const assets = await this.assetDatabase.store()
      const source = await resolveAssetRef(assets, scope, input.source)
      const snapshot = buildInitialSnapshot(input, source)
      await this.checkWrite(route, scope, assets, snapshot)
      const now = new Date().toISOString()
      const record = initialRecord(editorScopeOf(scope), snapshot, scope.userId, now)
      const created = await store.createInitial(editorScopeOf(scope), record)
      if (created.kind === 'exists') {
        throw new EditorError('EDITOR_ALREADY_INITIALIZED', '工程时间线已初始化。')
      }
      const records = await store.listRevisions(editorScopeOf(scope))
      this.audit(scope, 'initialize_project_editor', { revision: 0 })
      return {
        status: 201,
        body: {
          status: 'ok',
          projectVersion: scope.projectVersion,
          editor: editorStateOf(records, created.record),
        },
      }
    })
  }

  async saveRevision(route: EditorRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'save_project_editor_revision', true, async (scope) => {
      const input: SaveEditorInput = inputOf(parseSaveEditorBody(body))
      assertProjectVersion(input.projectVersion, scope)
      const store = await this.database.store()
      const current = await store.findCurrent(editorScopeOf(scope))
      if (!current) throw new EditorError('EDITOR_NOT_INITIALIZED', '工程时间线尚未初始化。')
      if (current.revision !== input.expectedRevision) throw staleRevisionError()
      const assets = await this.assetDatabase.store()
      const refs = await resolveReplacementAssets(assets, scope, input.replacements)
      const baseSnapshot = buildRevisionSnapshot(current.snapshot, input, refs)
      const snapshot = await this.applyPauseTrim(store, editorScopeOf(scope), baseSnapshot, input)
      await accessibleAsset(assets, scope, snapshot.source.asset)
      await this.checkWrite(route, scope, assets, snapshot)
      const nextRevision = current.revision + 1
      const now = new Date().toISOString()
      const record = revisionRecord(editorScopeOf(scope), nextRevision, snapshot, scope.userId, now)
      const result = await store.appendRevision({
        scope: editorScopeOf(scope),
        expectedRevision: input.expectedRevision,
        record,
      })
      if (result.kind === 'stale') throw staleRevisionError()
      if (result.kind === 'not_initialized') {
        throw new EditorError('EDITOR_NOT_INITIALIZED', '工程时间线尚未初始化。')
      }
      if (result.kind === 'conflict') {
        throw new EditorError('EDITOR_REVISION_CONFLICT', '工程修订已变化，请刷新后重试。')
      }
      const records = await store.listRevisions(editorScopeOf(scope))
      this.audit(scope, 'save_project_editor_revision', {
        revision: nextRevision,
        expectedRevision: input.expectedRevision,
        replacementCount: snapshot.replacements.length,
        pauseTrimEnabled: snapshot.pauseTrim?.enabled ?? false,
        pauseTrimCutCount: snapshot.pauseTrim?.cuts.length ?? 0,
      })
      return {
        status: 201,
        body: {
          status: 'ok',
          projectVersion: scope.projectVersion,
          editor: editorStateOf(records, result.record),
        },
      }
    })
  }

  private async checkWrite(
    route: EditorRoute,
    scope: ServiceScope,
    assets: AssetStore,
    snapshot: EditorSnapshot,
  ) {
    const checked = await verifyEditorMedia(this.platform, scope, snapshot, route.signal)
    // 读取和解码可能跨越撤权。进入原有修订事务前重新核对项目与锁定素材。
    const current = await this.workbench.authorizeProjectScope(
      { ...route, action: 'write_project_editor' },
      true,
    )
    if (current.userId !== scope.userId || current.ownerNamespace !== scope.ownerNamespace) {
      throw new EditorError('EDITOR_ASSET_UNAVAILABLE', '工程授权已经改变。')
    }
    if (current.project.version !== scope.projectVersion) {
      throw new EditorError('EDITOR_PROJECT_STALE', '工程版本已变化，请重新加载后修改。')
    }
    for (const ref of checked) {
      const live = await resolveAssetRef(assets, scope, ref)
      if (
        live.sha256 !== ref.sha256 ||
        live.byteSize !== ref.byteSize ||
        live.contentType !== ref.contentType
      ) {
        throw new EditorError('EDITOR_ASSET_VERSION_UNAVAILABLE', '素材版本已变化。')
      }
    }
    route.signal?.throwIfAborted()
  }

  private async applyPauseTrim(
    store: EditorStore,
    scope: EditorScope,
    base: EditorSnapshot,
    input: SaveEditorInput,
  ): Promise<EditorSnapshot> {
    if (!input.pauseTrim) return base
    const analysisId = input.pauseTrim.enabled ? input.pauseTrim.analysisId : undefined
    const analysis = analysisId === undefined ? null : await store.findPauseTrimAnalysis(scope, analysisId)
    const pauseTrim = pauseTrimStateOf({ snapshot: base, request: input.pauseTrim, analysis })
    return pauseTrim === undefined ? base : { ...base, pauseTrim }
  }

  private async withScope<T extends AccessResult>(
    route: EditorRoute,
    action: string,
    writable: boolean,
    operation: (scope: ServiceScope) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
        action,
      },
      writable,
    )
    if (authorized.workbench !== 'cy') {
      this.guard.deny(
        action,
        'editor_workbench_forbidden',
        { userId: authorized.userId, workspaceId: authorized.workspaceId, workbench: authorized.workbench },
        { code: 'EDITOR_WORKBENCH_FORBIDDEN', message: '工程剪辑仅属于 CY 工作台', status: 403 },
      )
    }
    const scope: ServiceScope = {
      ...authorized,
      workbench: 'cy',
      projectId: authorized.project.id,
      projectVersion: authorized.project.version,
    }
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof EditorError)) throw error
      const failure = editorFailureByCode[error.code]
      return this.guard.deny(
        action,
        failure.reason,
        {
          userId: scope.userId,
          workspaceId: scope.workspaceId,
          workbench: scope.workbench,
          projectId: scope.projectId,
          code: error.code,
        },
        { code: error.code, status: failure.status, message: error.message || failure.message },
      )
    }
  }

  private audit(scope: ServiceScope, action: string, fields: Readonly<Record<string, unknown>>): void {
    this.guard.log('editor.audit', {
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
