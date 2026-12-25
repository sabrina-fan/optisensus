import { Inject, Injectable } from '@nestjs/common'
import { AccessDatabaseService } from './access-database.service.js'
import { AccessError, accessFail, isIdentifier, isWorkbenchKind, type AccessResult } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { frameJobRequestOf, type ParsedFrameJob } from './frame-job-policy.js'
import { recordFrameCleanup } from './frame-job-cleanup.js'
import type { FrameJobRoute } from './frame-job-route.js'
import {
  issuePreviewLink as issuePreview,
  readPreviewObject,
  refreshPreviewLink as refreshPreview,
  revokePreviewLink as revokePreview,
  verifyPreviewReadToken,
} from './frame-studio-preview.js'
import { verifyAndRegisterFrameOutput } from './frame-studio-output.js'
import { checkSourceForCreate, evaluateReadinessRequest, type StudioDeps } from './frame-studio-readiness.js'
import { readSourceVideo } from './frame-studio-source.js'
import { parseReadinessBody } from './frame-studio-types.js'
import { IdentityService } from './identity.service.js'
import { currentTraceId } from './observability-context.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { TaskDatabaseService } from './task-database.service.js'
import { TaskMediaGateway } from './task-media.gateway.js'
import { TaskError, taskRequestOf } from './task-policy.js'
import type { TaskRecord, TaskScope } from './task-records.js'
import type { ExecutionValue, TerminalOutputDecision } from './task-service-shared.js'
import type { TaskStore } from './task-store.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

type StudioSession = {
  readonly scope: TaskScope
  readonly store: TaskStore
  readonly userId: string
}

type PreviewSession = StudioSession & { readonly platform: PlatformAssetsClient }

@Injectable()
export class FrameStudioService {
  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(TaskDatabaseService) private readonly taskDatabase: TaskDatabaseService,
    @Inject(AssetDatabaseService) private readonly assetDatabase: AssetDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccessDatabaseService) private readonly accessDatabase: AccessDatabaseService,
  ) {}

  private platform(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private async sessionOf(route: FrameJobRoute, action: string, writable: boolean): Promise<StudioSession> {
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
    return {
      scope: {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        projectId: authorized.project.id,
        workbench: authorized.workbench,
      },
      store: await this.taskDatabase.store(),
      userId: authorized.userId,
    }
  }

  private async studioDeps(scope: TaskScope, userId: string): Promise<StudioDeps> {
    return {
      assetStore: await this.assetDatabase.store(),
      platform: this.platform(),
      gateway: new TaskMediaGateway(this.identity),
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      projectId: scope.projectId,
      workbench: scope.workbench,
      userId,
      traceId: currentTraceId() ?? 'trace-unavailable',
    }
  }

  private async previewSession(
    route: FrameJobRoute,
    action: string,
    writable: boolean,
  ): Promise<PreviewSession> {
    const session = await this.sessionOf(route, action, writable)
    return { ...session, platform: this.platform() }
  }

  async sourceReadiness(route: FrameJobRoute, body: unknown): Promise<AccessResult> {
    const session = await this.sessionOf(route, 'check_frame_source_readiness', false)
    const parsed = parseReadinessBody(body)
    if (parsed === undefined)
      accessFail('FRAME_READINESS_INPUT_INVALID', '就绪核对参数不合法', 400, 'invalid_input')
    const deps = await this.studioDeps(session.scope, session.userId)
    const result = await evaluateReadinessRequest(deps, parsed)
    return { status: 200, body: { status: 'ok', readiness: result } }
  }

  async verifyFrameCreate(scope: TaskScope, userId: string, parsed: ParsedFrameJob): Promise<void> {
    if (parsed.attachments === undefined) return
    const { frameContext, requestPoint } = frameJobRequestOf(parsed.request)
    const checked = await checkSourceForCreate(await this.studioDeps(scope, userId), {
      frameContext,
      source: parsed.request.source,
      requestPoint,
    })
    if (!checked.ok) throw new TaskError('SOURCE_NOT_READY', checked.readiness.message)
  }

  async verifyFrameAuthorization(scope: TaskScope, userId: string, task: TaskRecord): Promise<void> {
    const request = taskRequestOf(task.requestJson)
    const { frameContext, requestPoint } = frameJobRequestOf(request)
    if (
      task.sourceVersionId !== request.source.versionId ||
      task.sourceSha256 !== request.source.sha256 ||
      task.sourceByteSize !== request.source.byteSize ||
      task.sourceObjectVersion !== request.source.objectVersion
    ) {
      throw new TaskError('SOURCE_AUTHORIZATION_INVALID', '素材版本授权与任务记录不一致，请重新授权')
    }
    const checked = await checkSourceForCreate(await this.studioDeps(scope, userId), {
      frameContext,
      source: request.source,
      requestPoint,
    })
    if (!checked.ok) {
      throw new TaskError('SOURCE_AUTHORIZATION_INVALID', checked.readiness.message)
    }
  }

  async recordCancellationCleanup(
    scope: TaskScope,
    task: TaskRecord,
    gateway: TaskMediaGateway,
  ): Promise<void> {
    const deps = await this.studioDeps(scope, task.createdByUserId)
    await recordFrameCleanup({
      store: await this.taskDatabase.store(),
      scope,
      task,
      gateway,
      assetStore: deps.assetStore,
      platform: deps.platform,
    })
  }

  async verifyAndRegisterOutput(
    task: TaskRecord,
    execution: ExecutionValue,
    now: Date,
  ): Promise<TerminalOutputDecision> {
    const request = taskRequestOf(task.requestJson)
    if (request.attachments === undefined || request.attachments.length === 0) {
      return { ok: true, output: execution.output }
    }
    const assetStore = await this.assetDatabase.store()
    return verifyAndRegisterFrameOutput(
      { assetStore, platform: this.platform() },
      task,
      execution,
      request,
      now,
    )
  }

  async readSourceVideo(
    route: FrameJobRoute,
    versionId: string,
    rangeHeader: string | undefined,
  ): Promise<AccessResult> {
    const session = await this.previewSession(route, 'read_frame_source_video', false)
    return readSourceVideo(
      {
        assetStore: await this.assetDatabase.store(),
        platform: session.platform,
        workspaceId: session.scope.workspaceId,
        ownerNamespace: session.scope.ownerNamespace,
        projectId: session.scope.projectId,
        userId: session.userId,
      },
      versionId,
      rangeHeader,
    )
  }

  async issuePreviewLink(route: FrameJobRoute, jobId: string): Promise<AccessResult> {
    const session = await this.previewSession(route, 'issue_frame_preview_link', false)
    return issuePreview(
      { store: session.store, scope: session.scope, platform: session.platform },
      jobId,
      session.userId,
    )
  }

  async refreshPreviewLink(route: FrameJobRoute, jobId: string): Promise<AccessResult> {
    const session = await this.previewSession(route, 'refresh_frame_preview_link', false)
    return refreshPreview(
      { store: session.store, scope: session.scope, platform: session.platform },
      jobId,
      session.userId,
    )
  }

  async revokePreviewLink(route: FrameJobRoute, jobId: string): Promise<AccessResult> {
    const session = await this.previewSession(route, 'revoke_frame_preview_link', true)
    return revokePreview(
      { store: session.store, scope: session.scope, platform: session.platform },
      jobId,
      session.userId,
    )
  }

  private async residualPreviewSession(
    route: FrameJobRoute,
    jobId: string,
    token: string,
  ): Promise<PreviewSession> {
    const payload = verifyPreviewReadToken(jobId, token)
    const session = await this.identity.requireWorkbenchSession(route.cookieHeader)
    if (session.user.id !== payload.actorId) {
      accessFail('PREVIEW_LINK_INVALID', '预览链接无效', 403, 'preview_invalid')
    }
    if (
      !isIdentifier(route.workspaceId) ||
      !isWorkbenchKind(route.workbench) ||
      !isIdentifier(route.projectId)
    ) {
      accessFail('WORKBENCH_FORBIDDEN', '无权访问该工作台', 403, 'workbench_forbidden')
    }
    const project = await (
      await this.accessDatabase.store()
    ).projectRouteScope(route.workspaceId, route.workbench, route.projectId)
    if (project === null) {
      accessFail('WORKBENCH_FORBIDDEN', '无权访问该工作台', 403, 'workbench_forbidden')
    }
    return {
      scope: {
        workspaceId: route.workspaceId,
        ownerNamespace: project.ownerNamespace,
        projectId: project.id,
        workbench: route.workbench,
      },
      store: await this.taskDatabase.store(),
      userId: session.user.id,
      platform: this.platform(),
    }
  }

  async readPreview(
    route: FrameJobRoute,
    jobId: string,
    token: string,
    rangeHeader: string | undefined,
  ): Promise<AccessResult> {
    try {
      const session = await this.previewSession(route, 'read_frame_preview', false)
      return await readPreviewObject(
        { store: session.store, scope: session.scope, platform: session.platform },
        jobId,
        token,
        { actorId: session.userId, rangeHeader },
      )
    } catch (error) {
      if (!(error instanceof AccessError) || error.code !== 'WORKBENCH_FORBIDDEN') throw error
      const residual = await this.residualPreviewSession(route, jobId, token)
      return readPreviewObject(
        { store: residual.store, scope: residual.scope, platform: residual.platform },
        jobId,
        token,
        { actorId: residual.userId, rangeHeader, residual: true },
      )
    }
  }
}
