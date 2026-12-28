import { Inject, Injectable } from '@nestjs/common'
import { isDeepStrictEqual } from 'node:util'
import {
  editApprovalScopeOf,
  type EditApprovalHttpScope,
  type EditApprovalRoute,
} from './edit-approval-http-support.js'
import type { EditApprovalFlowRecord, RenderArtifact } from './edit-approval/types.js'
import { EditRevisionAnnotationsService } from './edit-revision-annotations.service.js'
import { EditRevisionContextService } from './edit-revision-context.service.js'
import { capture, framePlans, unavailable } from './edit-revision-frame-tasks.js'
import { resolvePatchFrames, type PatchFrames } from './edit-revision-frames.js'
import { EditRevisionModelService } from './edit-revision-model.service.js'
import { EditRevisionResourcesService } from './edit-revision-resources.service.js'
import { EditRevisionError } from './edit-revision/errors.js'
import type { GeneratePatchBody } from './edit-revision/input.js'
import type { EditAnnotationRecord } from './edit-revision/types.js'
import { IdentityService } from './identity.service.js'
import { currentTraceId } from './observability-context.js'
import { TaskDatabaseService } from './task-database.service.js'
import { taskAssetsClient } from './task-media-probe.js'
import { TaskMediaGateway } from './task-media.gateway.js'
import { TaskService } from './task.service.js'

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
export class EditRevisionCaptureService {
  constructor(
    @Inject(TaskService) private readonly tasks: TaskService,
    @Inject(TaskDatabaseService) private readonly database: TaskDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  async auto(request: VisionRequest, artifact: RenderArtifact, check: () => Promise<void>) {
    const { scope, route } = request
    const platform = taskAssetsClient(this.identity.serviceJwtConfig())
    const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
    const version = await platform.getVersion(caller, artifact.outputVersionId)
    if (
      version.status !== 'ready' ||
      version.versionId !== artifact.outputVersionId ||
      version.sha256 !== artifact.outputSha256 ||
      version.byteSize !== artifact.outputBytes ||
      version.contentType !== 'video/mp4'
    )
      unavailable('目标视频版本不可用')
    const result = await new TaskMediaGateway(this.identity).probeVersion({
      ownerNamespace: scope.ownerNamespace,
      userId: scope.userId,
      traceId: currentTraceId() ?? 'cy-revision',
      assetVersionId: version.versionId,
      objectVersion: version.versionId,
      sha256: version.sha256,
      byteSize: version.byteSize,
    })
    if (result.kind !== 'found') unavailable('无法核验当前视频')
    const probe = result.value
    const plans = framePlans(probe, artifact)
    const store = await this.database.store()
    const images = []
    for (const plan of plans) {
      await check()
      images.push(await capture({ scope, route, store, tasks: this.tasks, artifact, platform, probe }, plan))
    }
    return { images, plans }
  }
}
@Injectable()
export class EditRevisionVisionService {
  constructor(
    @Inject(EditRevisionAnnotationsService) private readonly annotations: EditRevisionAnnotationsService,
    @Inject(EditRevisionContextService) private readonly context: EditRevisionContextService,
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
    const store = await this.context.store()
    for (const entry of selected) {
      const saved = await store.findAnnotation(key, flow.id, entry.id)
      if (!isDeepStrictEqual(saved, entry)) throw new EditRevisionError('EDIT_REVISION_STALE', '批注已更新')
    }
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
    const artifact = target(flow)
    // 尚未选定排版时没有已登记的排版截图，不拿配方输入图冒充当前排版。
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
