import { Inject, Injectable } from '@nestjs/common'
import type { EditApprovalHttpScope, EditApprovalRoute } from './edit-approval-http-support.js'
import type { RenderArtifact } from './edit-approval/types.js'
import { capture, framePlans, unavailable } from './edit-revision-frame-tasks.js'
import { IdentityService } from './identity.service.js'
import { currentTraceId } from './observability-context.js'
import { TaskDatabaseService } from './task-database.service.js'
import { taskAssetsClient } from './task-media-probe.js'
import { TaskMediaGateway } from './task-media.gateway.js'
import { TaskService } from './task.service.js'

@Injectable()
export class EditRevisionCaptureService {
  constructor(
    @Inject(TaskService) private readonly tasks: TaskService,
    @Inject(TaskDatabaseService) private readonly database: TaskDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  async auto(
    request: {
      scope: EditApprovalHttpScope
      route: EditApprovalRoute
      frame?: number
      layout?: 'prepare' | 'existing'
    },
    artifact: RenderArtifact,
    check: () => Promise<void>,
  ) {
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
    const all = framePlans(probe, artifact, request.frame)
    const plans = request.layout ? all.slice(1, 2) : all
    const store = await this.database.store()
    const images = []
    for (const plan of plans) {
      await check()
      images.push(
        await capture(
          {
            scope,
            route,
            store,
            tasks: this.tasks,
            artifact,
            platform,
            probe,
            existingOnly: request.layout === 'existing',
          },
          plan,
        ),
      )
    }
    return { images, plans }
  }
}
