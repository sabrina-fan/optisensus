import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import type { AssetRecord, VersionLinkRecord } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { EditorDeliveryDatabaseService } from './editor-delivery-database.service.js'
import { SoundContextService } from './sound-context.service.js'
import { SoundError } from './sound/errors.js'
import type { SoundHttpScope, SoundRoute } from './sound-http-support.js'
import {
  editorTimelineOf,
  soundExportIdParam,
  soundRevisionParam,
  soundScopeOf,
} from './sound-http-support.js'
import { parseEmptySoundBody, parseSaveSoundBody } from './sound/policy.js'
import { buildSoundSnapshot, summaryOfSnapshot } from './sound/plan.js'
import type {
  SoundExportRecord,
  SoundExportView,
  SoundExternalInput,
  SoundResolvedExternal,
  SoundRevisionRecord,
  SoundSnapshot,
  SoundState,
} from './sound/types.js'
import { approveLicense, isSupportedAudioType, normalizedContentType } from './sound/values.js'
import {
  editorInfoOf,
  soundExportViewOf,
  soundRevisionDetailOf,
  type SoundRevisionDetailView,
} from './sound-views.js'
import { SoundPlatformService } from './sound-platform.service.js'
import { SoundRenderService } from './sound-render.service.js'
import { requestDigestOf } from './observability-records.js'

async function accessibleAsset(
  assets: AssetStore,
  scope: SoundHttpScope,
  assetId: string,
): Promise<AssetRecord> {
  const asset = await assets.assetById(assetId, scope.workspaceId, scope.ownerNamespace)
  if (!asset || asset.status !== 'active') {
    throw new SoundError('SOUND_ASSET_UNAVAILABLE', '素材不存在或无权访问')
  }
  if (asset.projectId === scope.projectId) return asset
  const reference = await assets.referenceFor(
    scope.projectId,
    asset.id,
    scope.workspaceId,
    scope.ownerNamespace,
  )
  if (!reference || reference.state !== 'active') {
    throw new SoundError('SOUND_ASSET_UNAVAILABLE', '素材不存在或无权访问')
  }
  return asset
}

async function versionLinkOf(
  assets: AssetStore,
  scope: SoundHttpScope,
  asset: AssetRecord,
  versionId: string,
): Promise<VersionLinkRecord> {
  const link = await assets.versionLinkByPlatformId(versionId, scope.workspaceId, scope.ownerNamespace)
  if (!link || link.assetId !== asset.id) {
    throw new SoundError('SOUND_ASSET_VERSION_UNAVAILABLE', '素材版本不存在或无权访问')
  }
  return link
}

async function resolveOneExternal(
  assets: AssetStore,
  scope: SoundHttpScope,
  input: SoundExternalInput,
): Promise<SoundResolvedExternal> {
  const license = approveLicense(input.license)
  const asset = await accessibleAsset(assets, scope, input.assetId)
  const link = await versionLinkOf(assets, scope, asset, input.versionId)
  if (
    !normalizedContentType(link.contentType).startsWith('audio/') ||
    !isSupportedAudioType(link.contentType)
  ) {
    throw new SoundError('SOUND_ASSET_UNSUPPORTED', '外部音效仅支持音频素材。')
  }
  return {
    actionId: input.actionId,
    assetId: asset.id,
    versionId: link.platformVersionId,
    fileName: link.fileName,
    contentType: link.contentType,
    sha256: link.sha256,
    byteSize: link.byteSize,
    source: input.source,
    license,
    author: input.author ?? '',
  }
}

async function resolveExternal(
  assets: AssetStore,
  scope: SoundHttpScope,
  inputs: readonly SoundExternalInput[],
): Promise<SoundResolvedExternal[]> {
  for (const input of inputs) approveLicense(input.license)
  const resolved: SoundResolvedExternal[] = []
  for (const input of inputs) resolved.push(await resolveOneExternal(assets, scope, input))
  return resolved
}

function assertEditorBasis(
  editor: { revision: number } | null,
  expected: number,
): asserts editor is { revision: number } {
  if (!editor) throw new SoundError('SOUND_EDITOR_NOT_INITIALIZED', '工程时间线尚未初始化。')
  if (editor.revision !== expected) {
    throw new SoundError('SOUND_EDITOR_STALE', '工程已更新，请重新核对音效方案。')
  }
}

function assertRevisionBasis(current: { revision: number } | null, expected: number): void {
  if ((current?.revision ?? 0) !== expected) {
    throw new SoundError('SOUND_REVISION_STALE', '音效修订已变化，请刷新后重试。')
  }
}

function revisionRecordOf(
  scope: SoundHttpScope,
  snapshot: SoundSnapshot,
  revision: number,
  now: string,
): SoundRevisionRecord {
  return {
    id: `snd_${randomUUID()}`,
    scope: soundScopeOf(scope),
    revision,
    editorRevision: snapshot.editorRevision,
    snapshot,
    summary: summaryOfSnapshot({
      snapshot,
      revision,
      createdAt: now,
      createdByUserId: scope.userId,
    }),
    createdByUserId: scope.userId,
    createdAt: now,
  }
}

function saveAuditSummary(snapshot: SoundSnapshot, revision: number): Record<string, unknown> {
  return {
    operation: 'save',
    kind: 'sound_mix',
    revision,
    editorRevision: snapshot.editorRevision,
    profile: snapshot.profile,
    mutedShots: snapshot.mutedShots,
    cueCount: snapshot.cues.length,
    externalCount: snapshot.externalSounds.length,
    planDigest: snapshot.planDigest,
  }
}

@Injectable()
export class SoundHttpService {
  constructor(
    @Inject(EditorDeliveryDatabaseService) private readonly delivery: EditorDeliveryDatabaseService,
    @Inject(SoundContextService) private readonly context: SoundContextService,
    @Inject(SoundRenderService) private readonly renders: SoundRenderService,
    @Inject(SoundPlatformService) private readonly platform: SoundPlatformService,
  ) {}

  private async exportViews(
    scope: SoundHttpScope,
    records: readonly SoundExportRecord[],
  ): Promise<SoundExportView[]> {
    const caller = this.platform.callerOf(scope)
    const views: SoundExportView[] = []
    for (const record of records) {
      try {
        await this.renders.authorizeExport(scope, record)
      } catch (error) {
        if (error instanceof SoundError && error.code === 'SOUND_ASSET_UNAVAILABLE') continue
        throw error
      }
      const playback = await this.platform.playback(caller, record.outputVersionId)
      views.push(soundExportViewOf(record, playback))
    }
    return views
  }

  private async stateOf(scope: SoundHttpScope): Promise<SoundState> {
    const store = await this.context.store()
    const editorStore = await this.context.editorStore()
    const soundScope = soundScopeOf(scope)
    const editor = await editorStore.findCurrent(soundScope)
    const revisions = await store.listRevisions(soundScope)
    const exports = await this.exportViews(scope, await store.listExports(soundScope))
    const activeRecord = revisions[0] ?? null
    const active = activeRecord
      ? soundRevisionDetailOf(
          activeRecord,
          exports.filter((entry) => entry.revisionId === activeRecord.id),
        )
      : null
    return {
      initialized: activeRecord !== null,
      currentRevision: activeRecord?.revision ?? null,
      editor: editorInfoOf(editor),
      revisions: revisions.map((record) => record.summary),
      active,
      plan: await this.effectivePlanOf(scope, editor, activeRecord),
      planEditorRevision: editor?.revision ?? null,
      exporter: 'server-ffmpeg',
      exports,
    }
  }

  private async timelineOf(scope: SoundHttpScope, snapshot: import('./editor/types.js').EditorSnapshot) {
    const timeline = editorTimelineOf(snapshot)
    const db = await this.delivery.store()
    const handoff = await db.findHandoffByTarget(soundScopeOf(scope), scope.projectId)
    if (handoff?.sourceKind === 'book-draft' && handoff.metadata.bookShotEnds !== undefined) {
      if (
        handoff.sourceAsset.assetId !== timeline.assetId ||
        handoff.sourceAsset.versionId !== timeline.versionId
      )
        throw new SoundError('SOUND_INPUT_MISMATCH', '图书成片来源已变化')
      timeline.bookShotEnds = handoff.metadata.bookShotEnds
    }
    return timeline
  }

  private async effectivePlanOf(
    scope: SoundHttpScope,
    editor: { revision: number; snapshot: import('./editor/types.js').EditorSnapshot } | null,
    active: SoundRevisionRecord | null,
  ): Promise<SoundSnapshot | null> {
    if (editor === null) return null
    if (active !== null && active.editorRevision === editor.revision) return active.snapshot
    const timeline = await this.timelineOf(scope, editor.snapshot)
    return buildSoundSnapshot({
      editorRevision: editor.revision,
      timeline,
      profile: 'natural',
      mutedShots: [],
      externalSounds: [],
    }).snapshot
  }

  async getSound(route: SoundRoute): Promise<AccessResult> {
    return this.context.run(route, 'read_project_sound', false, async (scope) => ({
      status: 200,
      body: { status: 'ok', sound: await this.stateOf(scope) },
    }))
  }

  async getRevision(route: SoundRoute, rawRevision: string): Promise<AccessResult> {
    return this.context.run(route, 'read_project_sound_revision', false, async (scope) => {
      const revision = soundRevisionParam(rawRevision)
      const store = await this.context.store()
      const record = await store.findRevision(soundScopeOf(scope), revision)
      if (!record) throw new SoundError('SOUND_REVISION_NOT_FOUND', '音效修订不存在或无权访问')
      await this.renders.authorizeInputs(scope, record)
      const exports = (await store.listExports(soundScopeOf(scope))).filter(
        (entry) => entry.revisionId === record.id,
      )
      const detail: SoundRevisionDetailView = soundRevisionDetailOf(
        record,
        await this.exportViews(scope, exports),
      )
      return { status: 200, body: { status: 'ok', soundRevision: detail } }
    })
  }

  async saveRevision(route: SoundRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'save_project_sound_revision', true, async (scope) => {
      const started = Date.now()
      const state = await this.saveIn(scope, body, started)
      return { status: 201, body: { status: 'ok', sound: state } }
    })
  }

  private async saveIn(scope: SoundHttpScope, body: unknown, started: number): Promise<SoundState> {
    const parsed = parseSaveSoundBody(body)
    if (!parsed.ok) throw new SoundError('SOUND_INVALID_INPUT', '请求参数不合法')
    const input = parsed.value
    const editorStore = await this.context.editorStore()
    const editor = await editorStore.findCurrent(soundScopeOf(scope))
    assertEditorBasis(editor, input.editorRevision)
    const store = await this.context.store()
    const current = await store.findCurrent(soundScopeOf(scope))
    assertRevisionBasis(current, input.expectedRevision)
    const assets = await this.context.assetStore()
    const resolved = await resolveExternal(assets, scope, input.externalSounds)
    const timeline = await this.timelineOf(scope, editor.snapshot)
    const { snapshot } = buildSoundSnapshot({
      editorRevision: editor.revision,
      timeline,
      profile: input.profile,
      mutedShots: input.mutedShots,
      externalSounds: resolved,
    })
    const now = new Date().toISOString()
    const record = revisionRecordOf(scope, snapshot, (current?.revision ?? 0) + 1, now)
    const result = await store.appendRevision({
      scope: soundScopeOf(scope),
      expectedRevision: input.expectedRevision,
      record,
    })
    if (result.kind === 'stale') {
      throw new SoundError('SOUND_REVISION_STALE', '音效修订已变化，请刷新后重试。')
    }
    if (result.kind === 'conflict') {
      throw new SoundError('SOUND_REVISION_CONFLICT', '音效修订已变化，请刷新后重试。')
    }
    const state = await this.stateOf(scope)
    await this.context.audit(scope, 'save_project_sound_revision', {
      resourceType: 'sound_revision',
      resourceId: result.record.id,
      requestDigest: requestDigestOf(body),
      durationMs: Date.now() - started,
      resultSummary: saveAuditSummary(snapshot, result.record.revision),
    })
    return state
  }

  async exportRevision(route: SoundRoute, rawRevision: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'export_project_sound', true, async (scope) => {
      const started = Date.now()
      if (!parseEmptySoundBody(body)) throw new SoundError('SOUND_INVALID_INPUT', '请求参数不合法')
      const revisionNumber = soundRevisionParam(rawRevision)
      const store = await this.context.store()
      const revision = await store.findRevision(soundScopeOf(scope), revisionNumber)
      if (!revision) throw new SoundError('SOUND_REVISION_NOT_FOUND', '音效修订不存在或无权访问')
      const record = await this.renders.export(scope, revision)
      const playback = await this.platform.playback(this.platform.callerOf(scope), record.outputVersionId)
      const view = soundExportViewOf(record, playback)
      const summary = {
        operation: 'export',
        kind: 'sound_mix',
        revision: record.revision,
        profile: record.result.profile,
        cueCount: record.result.mix.cues.length,
        outputBytes: record.outputBytes,
        outputSha256: record.outputSha256,
        verificationOk: record.result.verification.ok,
      }
      await this.context.audit(scope, 'export_project_sound', {
        resourceType: 'sound_export',
        resourceId: record.id,
        requestDigest: requestDigestOf({ revision: revisionNumber }),
        durationMs: Date.now() - started,
        resultSummary: summary,
      })
      await this.context.event(scope, 'sound_export_usage', { ...summary, operation: 'export' })
      return { status: 201, body: { status: 'ok', soundExport: view } }
    })
  }

  async getExport(route: SoundRoute, exportId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_project_sound_export', false, async (scope) => {
      const id = soundExportIdParam(exportId)
      const store = await this.context.store()
      const record = await store.findExport(soundScopeOf(scope), id)
      if (!record) throw new SoundError('SOUND_EXPORT_NOT_FOUND', '混音导出不存在或无权访问')
      await this.renders.authorizeExport(scope, record)
      const playback = await this.platform.playback(this.platform.callerOf(scope), record.outputVersionId)
      return { status: 200, body: { status: 'ok', soundExport: soundExportViewOf(record, playback) } }
    })
  }

  async verifyExport(route: SoundRoute, exportId: string): Promise<AccessResult> {
    return this.context.run(route, 'verify_project_sound_export', false, async (scope) => {
      const id = soundExportIdParam(exportId)
      const store = await this.context.store()
      const record = await store.findExport(soundScopeOf(scope), id)
      if (!record) throw new SoundError('SOUND_EXPORT_NOT_FOUND', '混音导出不存在或无权访问')
      const outcome = await this.renders.verify(scope, record)
      return { status: 200, body: { status: 'ok', verification: outcome.verification } }
    })
  }

  async compareExports(route: SoundRoute, leftRaw: string, rightRaw: string): Promise<AccessResult> {
    return this.context.run(route, 'compare_project_sound_exports', false, async (scope) => {
      const leftId = soundExportIdParam(leftRaw)
      const rightId = soundExportIdParam(rightRaw)
      const store = await this.context.store()
      const soundScope = soundScopeOf(scope)
      const left = await store.findExport(soundScope, leftId)
      const right = await store.findExport(soundScope, rightId)
      if (!left || !right) throw new SoundError('SOUND_EXPORT_NOT_FOUND', '混音导出不存在或无权访问')
      const comparison = await this.renders.compare(scope, left, right)
      return { status: 200, body: { status: 'ok', comparison } }
    })
  }
}
