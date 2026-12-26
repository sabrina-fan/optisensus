import { EditApprovalBindingService } from './edit-approval-binding.service.js'
import { renderOriginal } from './edit-approval-original-render.js'
import type { CardLayout } from './render/card-layout.js'
import { isDeepStrictEqual } from 'node:util'
import { Inject, Injectable } from '@nestjs/common'
import { AnimationPlatformService, type AnimationPlayback } from './animation-platform.service.js'
import { AnimationRenderService } from './animation-render.service.js'
import { ReferencePlatformService } from './reference-platform.service.js'
import type { ReferencePlayback } from './reference-proposals/types.js'
import { artifactFromRender, renderError, renderPlaybackError } from './edit-approval/artifacts.js'
import { digestWithoutSnapshot } from './edit-approval/selection.js'
import { EditApprovalError } from './edit-approval/errors.js'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import type {
  EditApprovalFlowRecord,
  EditFlowSnapshot,
  LockedScreenshotSnapshot,
  RenderArtifact,
} from './edit-approval/types.js'

export type EditPlaybackBundle = {
  frames: Record<string, ReferencePlayback>
  sample: AnimationPlayback | null
  final: AnimationPlayback | null
}

type FinalApproval = { approvalId: string; approvedByUserId: string }

type RenderActor = {
  userId: string
  approval?: FinalApproval
}

function lockedLayout(flow: EditFlowSnapshot, snapshot: LockedScreenshotSnapshot) {
  if (
    digestWithoutSnapshot(snapshot) !== snapshot.digest ||
    !isDeepStrictEqual(snapshot.binding, flow.state.binding) ||
    snapshot.mode !== flow.state.screenshotMode ||
    (snapshot.mode === 'layouts') !== Boolean(snapshot.layout)
  ) {
    throw new EditApprovalError('EDIT_APPROVAL_RENDER_FAILED', '截图快照与当前输入不一致')
  }
  // 参考模式确认同一提案的三个时刻，没有 A/B/C 选项。旧快照不补套当前提案。
  const { referencePalette, proposalLayoutKey } = snapshot.binding
  const selected =
    snapshot.layout ??
    (referencePalette && {
      layoutKey: proposalLayoutKey,
      palette: referencePalette,
      variant: 0,
    })
  return selected
    ? {
        layoutKey: selected.layoutKey,
        variant: selected.variant,
        palette: selected.palette,
        screenshotDigest: snapshot.digest,
      }
    : undefined
}

@Injectable()
export class EditApprovalRenderService {
  constructor(
    @Inject(EditApprovalBindingService) private readonly binding: EditApprovalBindingService,
    @Inject(AnimationRenderService) private readonly renders: AnimationRenderService,
    @Inject(AnimationPlatformService) private readonly animations: AnimationPlatformService,
    @Inject(ReferencePlatformService) private readonly references: ReferencePlatformService,
  ) {}

  private async verifySample(
    scope: EditApprovalHttpScope,
    sample: RenderArtifact | null,
    snapshotId: string,
    layout: CardLayout | undefined,
  ) {
    if (!sample) throw new EditApprovalError('EDIT_APPROVAL_RENDER_FAILED', '缺少已确认样片')
    const { record, verification } = await this.renders.verify(scope, sample.renderId)
    if (
      !verification.ok ||
      record.mode !== 'preview' ||
      record.snapshotId !== snapshotId ||
      record.outputSha256 !== sample.outputSha256 ||
      record.outputVersionId !== sample.outputVersionId ||
      !isDeepStrictEqual(record.manifest.layout, layout)
    ) {
      throw new EditApprovalError('EDIT_APPROVAL_RENDER_FAILED', '样片与确认排版不一致，请重新确认画面')
    }
    return record.outputSha256
  }

  async renderArtifact(
    scope: EditApprovalHttpScope,
    flow: EditFlowSnapshot,
    snapshot: LockedScreenshotSnapshot,
    mode: 'sample' | 'final',
    actor: RenderActor,
  ): Promise<RenderArtifact> {
    const layout = lockedLayout(flow, snapshot)
    if (snapshot.binding.original) {
      return renderOriginal({
        access: await this.binding.originalAccess(scope),
        renders: this.renders,
        flow,
        snapshot,
        layout,
        mode,
        approval: actor.approval,
      }).catch((error) => {
        throw renderError(error)
      })
    }
    let outcome: Awaited<ReturnType<AnimationRenderService['render']>>
    try {
      const approvedOutput =
        mode === 'final'
          ? await this.verifySample(scope, flow.state.sample, snapshot.binding.animationSnapshotId, layout)
          : undefined
      outcome = await this.renders.render(
        scope,
        flow.state.binding.animationSnapshotId,
        mode === 'sample' ? 'preview' : 'final',
        layout,
        approvedOutput,
      )
    } catch (error) {
      throw renderError(error)
    }
    if (outcome.record.snapshotDigest !== flow.state.binding.animationSnapshotDigest) {
      throw new EditApprovalError('EDIT_APPROVAL_RENDER_FAILED', '渲染结果与当前动画快照不一致')
    }
    return artifactFromRender(outcome.record, {
      snapshotDigest: outcome.record.snapshotDigest,
      screenshotSnapshotDigest: snapshot.digest,
      flowVersion: flow.version,
      actorUserId: actor.userId,
      approvalId: actor.approval?.approvalId ?? null,
      approvedByUserId: actor.approval?.approvedByUserId ?? null,
    })
  }

  async saveWithOriginalHold(
    scope: EditApprovalHttpScope,
    flow: EditFlowSnapshot,
    artifact: RenderArtifact,
    save: () => Promise<EditApprovalFlowRecord>,
  ) {
    if (!flow.state.binding.original) return save()
    const caller = this.animations.callerOf(scope)
    const holder = 'animation:' + artifact.renderId
    const version = artifact.outputVersionId
    await this.animations.acquireOutputHold(caller, version, holder).catch((error) => {
      throw renderError(error)
    })
    // 申请持有会等待外部回执。再次核对引用后按原审批版本写入，明确未写入时只释放本次持有。
    let saving = false
    try {
      await this.binding.authorizeOriginal(scope, flow)
      saving = true
      return await save()
    } catch (error) {
      if (!saving || error instanceof EditApprovalError) {
        await this.animations.releaseOutputHold(caller, version, holder).catch((failure) => {
          throw renderError(failure)
        })
      }
      throw error
    }
  }

  private frameVersionIds(flow: EditFlowSnapshot): string[] {
    const ids = new Set<string>()
    for (const candidate of flow.state.candidates) {
      if (candidate.kind === 'frame') ids.add(candidate.versionId)
    }
    for (const frame of flow.state.referenceFrames) ids.add(frame.versionId)
    for (const frame of flow.state.screenshotSnapshot?.frames ?? []) ids.add(frame.versionId)
    return [...ids]
  }

  private async framePlaybacks(
    scope: EditApprovalHttpScope,
    flow: EditFlowSnapshot,
  ): Promise<Record<string, ReferencePlayback>> {
    const result: Record<string, ReferencePlayback> = {}
    for (const versionId of this.frameVersionIds(flow)) {
      try {
        result[versionId] = await this.references.playback(scope, versionId)
      } catch (error) {
        throw renderPlaybackError(error)
      }
    }
    return result
  }

  private async animationPlayback(
    scope: EditApprovalHttpScope,
    artifact: RenderArtifact | null,
  ): Promise<AnimationPlayback | null> {
    if (!artifact) return null
    try {
      return await this.animations.playback(this.animations.callerOf(scope), artifact.outputVersionId)
    } catch (error) {
      throw renderPlaybackError(error)
    }
  }

  async playbacks(scope: EditApprovalHttpScope, flow: EditFlowSnapshot): Promise<EditPlaybackBundle> {
    await this.binding.authorizeOriginal(scope, flow)
    const frames = await this.framePlaybacks(scope, flow)
    return {
      frames,
      sample: await this.animationPlayback(scope, flow.state.sample),
      final: await this.animationPlayback(scope, flow.state.final),
    }
  }
}
