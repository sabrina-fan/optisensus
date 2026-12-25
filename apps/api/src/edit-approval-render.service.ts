import { Inject, Injectable } from '@nestjs/common'
import { AnimationPlatformService, type AnimationPlayback } from './animation-platform.service.js'
import { AnimationRenderService } from './animation-render.service.js'
import { ReferencePlatformService } from './reference-platform.service.js'
import type { ReferencePlayback } from './reference-proposals/types.js'
import { artifactFromRender, renderError, renderPlaybackError } from './edit-approval/artifacts.js'
import { EditApprovalError } from './edit-approval/errors.js'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import type { EditFlowSnapshot, LockedScreenshotSnapshot, RenderArtifact } from './edit-approval/types.js'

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

@Injectable()
export class EditApprovalRenderService {
  constructor(
    @Inject(AnimationRenderService) private readonly renders: AnimationRenderService,
    @Inject(AnimationPlatformService) private readonly animations: AnimationPlatformService,
    @Inject(ReferencePlatformService) private readonly references: ReferencePlatformService,
  ) {}

  async renderArtifact(
    scope: EditApprovalHttpScope,
    flow: EditFlowSnapshot,
    snapshot: LockedScreenshotSnapshot,
    mode: 'sample' | 'final',
    actor: RenderActor,
  ): Promise<RenderArtifact> {
    let outcome: Awaited<ReturnType<AnimationRenderService['render']>>
    try {
      outcome = await this.renders.render(
        scope,
        flow.state.binding.animationSnapshotId,
        mode === 'sample' ? 'preview' : 'final',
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
    const frames = await this.framePlaybacks(scope, flow)
    return {
      frames,
      sample: await this.animationPlayback(scope, flow.state.sample),
      final: await this.animationPlayback(scope, flow.state.final),
    }
  }
}
