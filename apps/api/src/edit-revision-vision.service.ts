import { EditRevisionLayoutService } from './edit-revision-layout.service.js'
import { Inject, Injectable } from '@nestjs/common'
import { isDeepStrictEqual } from 'node:util'
import {
  editApprovalScopeOf,
  type EditApprovalHttpScope,
  type EditApprovalRoute,
} from './edit-approval-http-support.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import { EditRevisionAnnotationsService } from './edit-revision-annotations.service.js'
import { unavailable } from './edit-revision-frame-tasks.js'
import { resolvePatchFrames, type PatchFrames } from './edit-revision-frames.js'
import { EditRevisionModelService } from './edit-revision-model.service.js'
import { EditRevisionResourcesService } from './edit-revision-resources.service.js'
import { EditRevisionError } from './edit-revision/errors.js'
import type { GeneratePatchBody } from './edit-revision/input.js'
import type { EditAnnotationRecord } from './edit-revision/types.js'
import { EditRevisionCaptureService } from './edit-revision-capture.service.js'
type VisionRequest = {
  scope: EditApprovalHttpScope
  route: EditApprovalRoute
  flow: EditApprovalFlowRecord
  parsed: GeneratePatchBody
  selected: EditAnnotationRecord[]
}

function target(flow: EditApprovalFlowRecord) {
  if (flow.stage === 'screenshots') return null
  const artifact = flow.state[flow.stage]
  if (
    !artifact ||
    !artifact.verification.ok ||
    artifact.flowVersion !== flow.version - 1 ||
    artifact.snapshotDigest !== flow.state.binding.animationSnapshotDigest ||
    artifact.screenshotSnapshotDigest !== flow.state.screenshotSnapshot?.digest
  )
    unavailable('当前视频版本与审批快照不一致')
  return artifact
}

@Injectable()
export class EditRevisionVisionService {
  constructor(
    @Inject(EditRevisionLayoutService) private readonly layouts: EditRevisionLayoutService,
    @Inject(EditRevisionAnnotationsService) private readonly annotations: EditRevisionAnnotationsService,
    @Inject(EditRevisionModelService) private readonly model: EditRevisionModelService,
    @Inject(EditRevisionResourcesService) private readonly resources: EditRevisionResourcesService,
    @Inject(EditRevisionCaptureService) private readonly capture: EditRevisionCaptureService,
  ) {}

  private async recheck({ scope, flow, selected, parsed }: VisionRequest) {
    const key = editApprovalScopeOf(scope)
    const latest = await (await this.resources.approvalDb.store()).findFlow(key, flow.id)
    if (!latest || latest.version !== flow.version || !isDeepStrictEqual(target(latest), target(flow)))
      throw new EditRevisionError('EDIT_REVISION_STALE', '改片目标已变更')
    await this.resources.approvalBinding
      .authorizeOriginal(scope, latest)
      .catch(() => unavailable('原片授权已失效'))
    await this.annotations.assertCurrent(scope, flow.id, selected)
    if (parsed.replacementAsset) await this.resources.resolveImageAsset(scope, parsed.replacementAsset)
  }

  async resolve(request: VisionRequest): Promise<PatchFrames | undefined> {
    const { scope, parsed, selected, flow } = request
    if (!parsed.visionMode && !parsed.includeCurrentFrames) return
    const manual = () =>
      resolvePatchFrames(
        (att) => this.annotations.resolvePatchImage(scope, att, parsed.visionMode),
        flow.version,
        selected,
        parsed.visionMode,
      )
    const initial = await manual()
    if (!parsed.visionMode) return initial
    await this.model.requireVision(editApprovalScopeOf(scope), scope.userId, parsed.profileKey)
    if (parsed.layoutPreview) {
      const { slot, renderId, versionId, sha256 } = parsed.layoutPreview
      const image = await this.layouts.image(request, slot, renderId, 'existing')
      if (image.sample.assetVersionId !== versionId || image.sample.digest !== sha256)
        unavailable('排版图版本或摘要不匹配')
      await this.recheck(request)
      const checked = await manual()
      return {
        ...checked,
        images: [...checked.images, image],
        layout: { slot, image: checked.images.length + 1 },
      }
    }
    const artifact = target(flow)
    if (!artifact) {
      await this.recheck(request)
      const frames = await manual()
      return frames.images.length ? frames : undefined
    }
    const { images, plans } = await this.capture.auto(request, artifact, async () => {
      await this.recheck(request)
      await manual()
    })
    await this.recheck(request)
    const checked = await manual()
    return {
      ...checked,
      images: [...checked.images, ...images],
      automatic: plans.map((plan) => ({
        image: checked.images.length + plan.index + 1,
        seconds: plan.seconds,
        version: artifact.outputVersionId,
      })),
    }
  }
}
