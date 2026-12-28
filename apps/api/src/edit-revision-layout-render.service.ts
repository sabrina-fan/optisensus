import { AccessError } from './access-policy.js'
import { Inject, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { AnimationPlatformService } from './animation-platform.service.js'
import { AnimationRenderService } from './animation-render.service.js'
import type { AnimationRenderRecord } from './animation/types.js'
import type { CardLayout } from './render/card-layout.js'
import {
  editApprovalScopeOf,
  type EditApprovalHttpScope,
  type EditApprovalRoute,
} from './edit-approval-http-support.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import { EditRevisionDatabaseService } from './edit-revision-database.service.js'
import { EditRevisionResourcesService } from './edit-revision-resources.service.js'
import { EditRevisionError } from './edit-revision/errors.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

type Request = { scope: EditApprovalHttpScope; route: EditApprovalRoute; flow: EditApprovalFlowRecord }
type Target = Pick<AnimationRenderRecord, 'id' | 'outputVersionId'>

@Injectable()
export class EditRevisionLayoutRenderService {
  constructor(
    @Inject(AnimationRenderService) private readonly renderer: AnimationRenderService,
    @Inject(AnimationPlatformService) private readonly platform: AnimationPlatformService,
    @Inject(EditRevisionDatabaseService) private readonly database: EditRevisionDatabaseService,
    @Inject(EditRevisionResourcesService) private readonly resources: EditRevisionResourcesService,
    @Inject(WorkbenchAccessService) private readonly access: WorkbenchAccessService,
  ) {}

  private async authorize({ scope, route }: Request) {
    const actor = await this.access.authorizeProjectScope({ ...route, action: 'generate_edit_patch' }, true)
    if (actor.userId !== scope.userId || actor.ownerNamespace !== scope.ownerNamespace)
      throw new EditRevisionError('EDIT_REVISION_STALE', '项目授权已变化')
  }

  private async produce(
    ctx: Request,
    layout: CardLayout,
    check: () => Promise<void>,
  ): Promise<AnimationRenderRecord> {
    const { scope, flow } = ctx
    const layer = await this.renderer.renderLayer(scope, flow.animationSnapshotId, 'preview', layout)
    await check()
    await this.authorize(ctx)
    const { rendered, verification, plan, snapshot, caller, animationScope } = layer
    const fileName = rendered.manifest.output.fileName
    const { version } = await this.platform.uploadOutput(caller, rendered.outputBytes, fileName)
    return {
      id: 'anr_' + randomUUID(),
      scope: animationScope,
      snapshotId: snapshot.id,
      snapshotDigest: plan.snapshotDigest,
      mode: 'preview',
      recipeDigest: plan.recipeDigest,
      outputVersionId: version.versionId,
      outputSha256: verification.outputSha256,
      outputBytes: verification.outputBytes,
      fileName,
      manifest: rendered.manifest,
      verification,
      createdByUserId: scope.userId,
      createdAt: new Date().toISOString(),
    }
  }

  private async compensate(scope: EditApprovalHttpScope, record: Target, digest: string) {
    const store = await this.resources.animations.store()
    const saved = await (
      await this.database.store()
    ).withLayoutLock(digest, () => store.findRender(editApprovalScopeOf(scope), record.id))
    // 提交回执丢失时，已登记的持有仍归该成品。
    if (saved) return
    const holderId = 'animation:' + record.id
    try {
      await this.platform.releaseOutputHold(this.platform.callerOf(scope), record.outputVersionId, holderId)
    } catch {
      await (
        await this.resources.assets.store()
      ).enqueueReleaseOutbox({
        id: 'obx_' + randomUUID(),
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        platformVersionId: record.outputVersionId,
        holderId,
      })
    }
  }

  async prepare(ctx: Request, layout: CardLayout, check: () => Promise<void>) {
    const { scope, flow } = ctx
    const database = await this.database.store()
    let provisional: Target | undefined
    try {
      const record = await database.withLayoutLock(layout.screenshotDigest, async (publish) => {
        await check()
        await this.authorize(ctx)
        const store = await this.resources.animations.store()
        const records = await store.listRenders(editApprovalScopeOf(scope), flow.animationSnapshotId)
        const saved = records.find(
          (r) =>
            r.mode === 'preview' &&
            r.createdByUserId === scope.userId &&
            isDeepStrictEqual(r.manifest.layout, layout),
        )
        if (saved) return saved
        const fresh = await this.produce(ctx, layout, check)
        provisional = fresh
        await this.platform.acquireOutputHold(
          this.platform.callerOf(scope),
          fresh.outputVersionId,
          'animation:' + fresh.id,
        )
        await check()
        await this.authorize(ctx)
        await publish(flow, fresh)
        return fresh
      })
      return { renderId: record.id, outputVersionId: record.outputVersionId }
    } catch (error) {
      if (provisional) await this.compensate(scope, provisional, layout.screenshotDigest)
      if (error instanceof EditRevisionError || error instanceof AccessError) throw error
      throw new EditRevisionError('EDIT_REVISION_FRAME_JOB_UNAVAILABLE', '无法准备排版预览，请刷新后重试')
    }
  }
}
