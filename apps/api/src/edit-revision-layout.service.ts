import { displayChoice, setDisplayFrame } from './edit-revision-display.js'
import { EditRevisionDatabaseService } from './edit-revision-database.service.js'
import { Inject, Injectable } from '@nestjs/common'
import { isDeepStrictEqual } from 'node:util'
import { EditRevisionLayoutRenderService } from './edit-revision-layout-render.service.js'
import { artifactFromRender } from './edit-approval/artifacts.js'
import { digestOf } from './edit-approval/digest.js'
import type { EditApprovalFlowRecord, EditTimeline } from './edit-approval/types.js'
import {
  editApprovalScopeOf,
  type EditApprovalHttpScope,
  type EditApprovalRoute,
} from './edit-approval-http-support.js'
import { EditRevisionAnnotationsService } from './edit-revision-annotations.service.js'
import { EditRevisionCaptureService } from './edit-revision-capture.service.js'
import { EditRevisionResourcesService } from './edit-revision-resources.service.js'
import { EditRevisionError } from './edit-revision/errors.js'
import { parseLayoutRequest } from './edit-revision/input.js'

type Context = { scope: EditApprovalHttpScope; route: EditApprovalRoute; flow: EditApprovalFlowRecord }

function stale(): never {
  throw new EditRevisionError('EDIT_REVISION_STALE', '排版预览已失效，请重新选择方案')
}
function sameFrameClock(render: EditTimeline, edit: EditTimeline) {
  return render.fps === edit.fps && render.frames === edit.frames
}
function layoutOf({ scope, flow }: Context, slot: string) {
  displayChoice(flow, slot)
  const { referencePalette, proposalLayoutKey } = flow.state.binding
  const candidate =
    flow.screenshotMode === 'reference' && referencePalette
      ? { kind: 'layout' as const, palette: referencePalette, layoutKey: proposalLayoutKey, variant: 0 }
      : flow.state.candidates.find((c) => c.kind === 'layout' && c.slot === slot)
  if (!candidate || candidate.kind === 'frame') stale()
  const { layoutKey, variant, palette } = candidate
  const screenshotDigest = digestOf({
    actor: scope.userId,
    scope: editApprovalScopeOf(scope),
    flow: flow.id,
    version: flow.version,
    binding: flow.state.binding,
    candidate,
  })
  return { layoutKey, variant, palette, screenshotDigest }
}

@Injectable()
export class EditRevisionLayoutService {
  private readonly pending = new Map<string, Promise<{ renderId: string; outputVersionId: string }>>()
  constructor(
    @Inject(EditRevisionDatabaseService) private readonly database: EditRevisionDatabaseService,
    @Inject(EditRevisionLayoutRenderService) private readonly renderer: EditRevisionLayoutRenderService,
    @Inject(EditRevisionResourcesService) private readonly resources: EditRevisionResourcesService,
    @Inject(EditRevisionAnnotationsService) private readonly annotations: EditRevisionAnnotationsService,
    @Inject(EditRevisionCaptureService) private readonly capture: EditRevisionCaptureService,
  ) {}
  private async check({ scope, flow }: Context) {
    const key = editApprovalScopeOf(scope)
    const approvals = await this.resources.approvalDb.store()
    const current = await approvals.findFlow(key, flow.id)
    if (await approvals.findActiveCheckpoint(key, flow.id))
      throw new EditRevisionError('EDIT_REVISION_LAYOUT_PAUSED', '任务已暂停，请先继续执行')
    if (!current || current.version !== flow.version || current.stage !== 'screenshots') stale()
    await this.resources.approvalBinding.authorizeOriginal(scope, current).catch(stale)
    const snapshot = await (
      await this.resources.animations.store()
    ).findSnapshot(key, current.animationSnapshotId)
    if (
      !snapshot ||
      !sameFrameClock(snapshot.snapshot.timeline, current.state.timeline) ||
      snapshot.snapshotDigest !== flow.animationSnapshotDigest ||
      snapshot.snapshotDigest !== current.state.binding.animationSnapshotDigest
    )
      stale()
    const asset = snapshot.snapshot.input.asset
    const allowed = await this.resources.resolveImageAsset(scope, asset)
    if (allowed.sha256 !== asset.sha256) stale()
  }
  async image(ctx: Context, slot: string, renderId: string, mode: 'prepare' | 'existing') {
    const { scope, flow } = ctx
    const layout = layoutOf(ctx, slot)
    await this.check(ctx)
    const store = await this.resources.animations.store()
    const record = await store.findRender(editApprovalScopeOf(scope), renderId)
    if (
      !record ||
      record.mode !== 'preview' ||
      record.createdByUserId !== scope.userId ||
      record.snapshotId !== flow.animationSnapshotId ||
      record.snapshotDigest !== flow.animationSnapshotDigest ||
      !record.verification.ok ||
      !isDeepStrictEqual(record.manifest.layout, layout)
    )
      stale()
    const artifact = artifactFromRender(record, {
      snapshotDigest: flow.animationSnapshotDigest,
      screenshotSnapshotDigest: layout.screenshotDigest,
      flowVersion: flow.version,
      actorUserId: scope.userId,
      approvalId: null,
      approvedByUserId: null,
    })
    const { frame } = displayChoice(flow, slot)
    const take = () => this.capture.auto({ ...ctx, frame, layout: mode }, artifact, () => this.check(ctx))
    const { images } =
      mode === 'existing'
        ? await take()
        : await (await this.database.store()).withLayoutLock(layout.screenshotDigest, take)
    await this.check(ctx)
    return images[0] ?? stale()
  }
  async prepare(ctx: Context, body: unknown) {
    const { slot, version, renderId, setFrame } = parseLayoutRequest(body)
    if (version !== ctx.flow.version) stale()
    const layout = layoutOf(ctx, slot)
    if (setFrame !== undefined) {
      await this.check(ctx)
      return setDisplayFrame(await this.resources.approvalDb.store(), ctx, slot, setFrame)
    }
    if (!renderId) {
      await this.check(ctx)
      const key = layout.screenshotDigest
      const pending =
        this.pending.get(key) ??
        this.renderer.prepare(ctx, layout, () => this.check(ctx)).finally(() => this.pending.delete(key))
      this.pending.set(key, pending)
      return pending
    }
    const { sample } = await this.image(ctx, slot, renderId, 'prepare')
    const versionId = sample.assetVersionId
    const previewUrl = await this.annotations.playbackUrlOf(ctx.scope, versionId)
    if (!previewUrl) stale()
    return { previewUrl, layoutPreview: { slot, renderId, versionId, sha256: sample.digest } }
  }
}
