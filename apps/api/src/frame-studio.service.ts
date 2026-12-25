import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { frameJobRequestOf, type ParsedFrameJob } from './frame-job-policy.js'
import type { FrameJobRoute } from './frame-job-route.js'
import {
  issuePreviewLink as issuePreview,
  readPreviewObject,
  refreshPreviewLink as refreshPreview,
  revokePreviewLink as revokePreview,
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
import { accessFail } from './access-policy.js'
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

  async readPreview(
    route: FrameJobRoute,
    jobId: string,
    token: string,
    rangeHeader: string | undefined,
  ): Promise<AccessResult> {
    const session = await this.previewSession(route, 'read_frame_preview', false)
    return readPreviewObject(
      { store: session.store, scope: session.scope, platform: session.platform },
      jobId,
      token,
      rangeHeader,
    )
  }
}
