import { editorLook } from './animation/editor-look.js'
import { EditorDatabaseService } from './editor-database.service.js'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import type { AssetRecord } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { AnimationContextService } from './animation-context.service.js'
import { AnimationError } from './animation/errors.js'
import type { AnimationHttpScope, AnimationRoute } from './animation-http-support.js'
import { animationScopeOf } from './animation-http-support.js'
import { AnimationPlatformService } from './animation-platform.service.js'
import { parseCreateAnimationSnapshotBody, type CreateAnimationSnapshotInput } from './animation/policy.js'
import { animationRecipesView } from './animation/recipes.js'
import { prepareSpoken, type SpokenServices } from './animation-spoken.js'
import { AnimationRenderService } from './animation-render.service.js'
import { buildAnimationSnapshot, renderPlanForSnapshot, snapshotDigestOf } from './animation/snapshot.js'
import type { AnimationMode, AnimationSnapshotRecord } from './animation/types.js'
import { animationImageType } from './animation/values.js'
import { verifyAnimationConsistency } from './animation/verify.js'
import { renderView, snapshotView } from './animation-views.js'
import { requestDigestOf } from './observability-records.js'
import { TemplateError } from './templates/errors.js'
import type { TemplateStore } from './template-store.js'
import type { TemplateVersion } from './templates/types.js'

type SnapshotAssetInput = {
  assetId: string
  versionId: string
  name: string
  contentType: string
  fileName: string
  sha256: string
  byteSize: number
}

async function accessibleAsset(
  assets: AssetStore,
  scope: AnimationHttpScope,
  assetId: string,
): Promise<AssetRecord> {
  const asset = await assets.assetById(assetId, scope.workspaceId, scope.ownerNamespace)
  if (!asset || asset.status !== 'active') {
    throw new AnimationError('ANIMATION_ASSET_UNAVAILABLE', '素材不存在或无权访问')
  }
  if (asset.projectId === scope.projectId) return asset
  const reference = await assets.referenceFor(
    scope.projectId,
    asset.id,
    scope.workspaceId,
    scope.ownerNamespace,
  )
  if (!reference || reference.state !== 'active') {
    throw new AnimationError('ANIMATION_ASSET_UNAVAILABLE', '素材不存在或无权访问')
  }
  return asset
}

async function resolveAsset(
  assets: AssetStore,
  scope: AnimationHttpScope,
  target: CreateAnimationSnapshotInput['asset'],
): Promise<SnapshotAssetInput> {
  const asset = await accessibleAsset(assets, scope, target.assetId)
  const link = await assets.versionLinkByPlatformId(target.versionId, scope.workspaceId, scope.ownerNamespace)
  if (!link || link.assetId !== asset.id) {
    throw new AnimationError('ANIMATION_ASSET_VERSION_UNAVAILABLE', '素材版本不存在或无权访问')
  }
  const contentType = animationImageType(link.contentType)
  if (!contentType) {
    throw new AnimationError('ANIMATION_ASSET_UNSUPPORTED', '动画素材仅支持 PNG 或 JPEG 图片')
  }
  return {
    assetId: asset.id,
    versionId: link.platformVersionId,
    name: asset.name,
    contentType,
    fileName: link.fileName,
    sha256: link.sha256,
    byteSize: link.byteSize,
  }
}

async function readAnimationTemplate(
  templates: TemplateStore,
  scope: AnimationHttpScope,
  target: CreateAnimationSnapshotInput['template'],
): Promise<TemplateVersion> {
  try {
    return await templates.read({
      scope: {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: 'cy',
      },
      kind: 'editing-style',
      templateId: target.templateId,
      version: target.version,
      purpose: 'new-run',
    })
  } catch (error) {
    if (!(error instanceof TemplateError)) throw error
    if (error.code === 'TEMPLATE_RETIRED') {
      throw new AnimationError('ANIMATION_TEMPLATE_RETIRED', '模板已停用，不能用于新动画快照')
    }
    if (
      error.code === 'TEMPLATE_NOT_FOUND' ||
      error.code === 'TEMPLATE_VERSION_NOT_FOUND' ||
      error.code === 'TEMPLATE_KIND_MISMATCH'
    ) {
      throw new AnimationError('ANIMATION_TEMPLATE_NOT_FOUND', '模板或版本不存在或无权访问')
    }
    throw new AnimationError('ANIMATION_TEMPLATE_INVALID', '模板内容不符合动画配方模板约定')
  }
}

@Injectable()
export class AnimationHttpService {
  constructor(
    @Inject(EditorDatabaseService) private readonly editor: EditorDatabaseService,
    @Inject(AnimationContextService) private readonly context: AnimationContextService,
    @Inject(AnimationRenderService) private readonly renders: AnimationRenderService,
    @Inject(AnimationPlatformService) private readonly platform: AnimationPlatformService,
  ) {}

  prepareSpoken(route: AnimationRoute, body: unknown, services: SpokenServices): Promise<AccessResult> {
    return prepareSpoken({ ...services, context: this.context, platform: this.platform }, route, body)
  }

  recipes(route: AnimationRoute): Promise<AccessResult> {
    return this.context.run(route, 'read_animation_recipes', false, async () => ({
      status: 200,
      body: { status: 'ok', recipes: animationRecipesView() },
    }))
  }

  listSnapshots(route: AnimationRoute): Promise<AccessResult> {
    return this.context.run(route, 'read_animation_snapshots', false, async (scope) => {
      const store = await this.context.store()
      const records = await store.listSnapshots(animationScopeOf(scope))
      return {
        status: 200,
        body: { status: 'ok', snapshots: records.map(snapshotView) },
      }
    })
  }

  private snapshotLook(assets: AssetStore, scope: AnimationHttpScope, input: CreateAnimationSnapshotInput) {
    return input.look
      ? editorLook(
          { editor: this.editor, assets, platform: this.platform },
          scope,
          input.look.editorRevision,
          input.output,
        )
      : undefined
  }
  createSnapshot(route: AnimationRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_animation_snapshot', true, async (scope) => {
      const started = Date.now()
      const parsed = parseCreateAnimationSnapshotBody(body)
      if (!parsed.ok) {
        throw new AnimationError('ANIMATION_INVALID_INPUT', '请求参数不合法')
      }
      const input = parsed.value
      const store = await this.context.store()
      const assets = await this.context.assetStore()
      const templates = await this.context.templateStore()
      const template = await readAnimationTemplate(templates, scope, input.template)
      const asset = await resolveAsset(assets, scope, input.asset)
      const snapshot = buildAnimationSnapshot({
        look: await this.snapshotLook(assets, scope, input),
        template: {
          templateId: template.templateId,
          version: template.version,
          name: template.name,
          snapshotHash: template.snapshotHash,
        },
        snapshot: template.snapshot,
        asset,
        output: input.output,
      })
      const record: AnimationSnapshotRecord = {
        id: `ans_${randomUUID()}`,
        scope: animationScopeOf(scope),
        snapshotDigest: snapshotDigestOf(snapshot),
        snapshot,
        createdByUserId: scope.userId,
        createdAt: new Date().toISOString(),
      }
      const stored = await store.createSnapshot(record)
      const view = snapshotView(stored)
      await this.context.audit(scope, 'create_animation_snapshot', {
        resourceType: 'animation_snapshot',
        resourceId: stored.id,
        requestDigest: requestDigestOf(body),
        durationMs: Date.now() - started,
        resultSummary: {
          operation: 'snapshot',
          kind: 'animation',
          templateId: snapshot.template.templateId,
          version: snapshot.template.version,
          width: snapshot.timeline.width,
          height: snapshot.timeline.height,
          byteSize: snapshot.input.asset.byteSize,
          sha256: snapshot.input.asset.sha256,
        },
      })
      return { status: 201, body: { status: 'ok', snapshot: view } }
    })
  }

  getSnapshot(route: AnimationRoute, snapshotId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_animation_snapshot', false, async (scope) => {
      const store = await this.context.store()
      const animationScope = animationScopeOf(scope)
      const record = await store.findSnapshot(animationScope, snapshotId)
      if (!record) {
        throw new AnimationError('ANIMATION_SNAPSHOT_NOT_FOUND', '动画快照不存在或无权访问')
      }
      const view = snapshotView(record)
      const renders = await store.listRenders(animationScope, snapshotId)
      const caller = this.platform.callerOf(scope)
      const renderViews: Record<string, unknown>[] = []
      for (const render of renders) {
        if (render.manifest.layout) continue
        const playback = await this.platform.playback(caller, render.outputVersionId)
        renderViews.push(renderView(render, playback))
      }
      return { status: 200, body: { status: 'ok', snapshot: view, renders: renderViews } }
    })
  }

  renderPreview(route: AnimationRoute, snapshotId: string): Promise<AccessResult> {
    return this.renderWith(route, snapshotId, 'preview')
  }

  renderFinal(route: AnimationRoute, snapshotId: string): Promise<AccessResult> {
    return this.renderWith(route, snapshotId, 'final')
  }

  private renderWith(route: AnimationRoute, snapshotId: string, mode: AnimationMode): Promise<AccessResult> {
    const action = mode === 'preview' ? 'render_animation_preview' : 'render_animation_final'
    return this.context.run(route, action, true, async (scope) => {
      const started = Date.now()
      const outcome = await this.renders.render(scope, snapshotId, mode)
      const playback = await this.platform.playback(
        this.platform.callerOf(scope),
        outcome.record.outputVersionId,
      )
      const view = renderView(outcome.record, playback)
      const payload = outcome.plan.payload
      const summary = {
        operation: mode,
        kind: 'animation',
        templateId: payload.template.templateId,
        version: payload.template.version,
        width: payload.timeline.width,
        height: payload.timeline.height,
        byteSize: outcome.record.outputBytes,
        sha256: outcome.record.outputSha256,
      }
      await this.context.audit(scope, action, {
        resourceType: 'animation_render',
        resourceId: outcome.record.id,
        requestDigest: requestDigestOf({ snapshotId, mode }),
        durationMs: Date.now() - started,
        resultSummary: summary,
      })
      await this.context.event(scope, 'animation_render_usage', {
        ...summary,
        operation: 'render',
        kind: mode,
      })
      return { status: 201, body: { status: 'ok', render: view } }
    })
  }

  getRender(route: AnimationRoute, renderId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_animation_render', false, async (scope) => {
      const store = await this.context.store()
      const record = await store.findRender(animationScopeOf(scope), renderId)
      if (!record) {
        throw new AnimationError('ANIMATION_RENDER_NOT_FOUND', '动画渲染结果不存在或无权访问')
      }
      const playback = await this.platform.playback(this.platform.callerOf(scope), record.outputVersionId)
      return { status: 200, body: { status: 'ok', render: renderView(record, playback) } }
    })
  }

  verifyRender(route: AnimationRoute, renderId: string): Promise<AccessResult> {
    return this.context.run(route, 'verify_animation_render', false, async (scope) => {
      const outcome = await this.renders.verify(scope, renderId)
      return { status: 200, body: { status: 'ok', verification: outcome.verification } }
    })
  }

  consistency(route: AnimationRoute, snapshotId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_animation_consistency', false, async (scope) => {
      const store = await this.context.store()
      const animationScope = animationScopeOf(scope)
      const snapshot = await store.findSnapshot(animationScope, snapshotId)
      if (!snapshot) {
        throw new AnimationError('ANIMATION_SNAPSHOT_NOT_FOUND', '动画快照不存在或无权访问')
      }
      const plan = renderPlanForSnapshot(snapshot.snapshot, snapshot.snapshotDigest)
      const preview = await store.latestRender(animationScope, snapshotId, 'preview', plan.recipeDigest)
      const final = await store.latestRender(animationScope, snapshotId, 'final', plan.recipeDigest)
      if (!preview || !final) {
        throw new AnimationError('ANIMATION_RENDERS_INCOMPLETE', '预览与正式渲染尚未全部完成，无法核对一致性')
      }
      const consistency = verifyAnimationConsistency({
        snapshotId: snapshot.id,
        plan,
        preview,
        final,
      })
      return { status: 200, body: { status: 'ok', consistency } }
    })
  }
}
