import { capabilities, scopeMember } from './access-role-scopes.js'
import { forOpening, type ScopedMembership } from './access-records.js'
import { Inject, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import {
  canWriteRole,
  isIdentifier,
  isWorkbenchKind,
  parseProjectNameBody,
  WORKBENCH_LABELS,
  type AccessResult,
  type ParsedValue,
  type WorkbenchKind,
  type WorkbenchRole,
} from './access-policy.js'
import { parseProjectCreation } from './project-create-intent.js'
import { AccessGuard } from './access-guard.js'
import type { AccessStore, EntitlementRecord, ProjectSummary, WorkspaceRecord } from './access-store.js'
import { AccessDatabaseService } from './access-database.service.js'
import { IdentityConfigError } from './identity-config.js'
import { noteTrace } from './observability-context.js'
import { IdentityService } from './identity.service.js'
import { resolveApiConfig } from './platform-readiness.js'
import {
  fetchPlatformProbe,
  probeResponseValid,
  probeResultBody,
  readProbePayload,
} from './platform-probe.js'
import { createServiceToken } from './service-token.js'

type ScopeContext = {
  userId: string
  store: AccessStore
  membership: ScopedMembership
  workspace: WorkspaceRecord
  entitlement: EntitlementRecord
}

export type AuthorizedWorkbenchScope = {
  userId: string
  workspaceId: string
  workbench: WorkbenchKind
  ownerNamespace: string
  role: WorkbenchRole
  canWrite: boolean
}

export type AuthorizedProjectScope = AuthorizedWorkbenchScope & { project: ProjectSummary }

function projectView(project: ProjectSummary, role: WorkbenchRole) {
  return { ...project, canWrite: canWriteRole(role) }
}

function jtiOf(body: Record<string, unknown>): string | undefined {
  return typeof body.jti === 'string' && body.jti.length > 0 ? body.jti : undefined
}

@Injectable()
export class WorkbenchAccessService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccessDatabaseService) private readonly database: AccessDatabaseService,
  ) {}

  private denyWorkbench(action: string, reason: string, fields: Readonly<Record<string, unknown>>): never {
    return this.guard.deny(action, reason, fields, {
      code: 'WORKBENCH_FORBIDDEN',
      message: '无权访问该工作台',
    })
  }

  private denyRole(context: ScopeContext, action: string): never {
    return this.guard.deny(
      action,
      'role_forbidden',
      {
        userId: context.userId,
        workspaceId: context.workspace.id,
        workbench: context.entitlement.workbench,
        code: 'ROLE_FORBIDDEN',
      },
      { code: 'ROLE_FORBIDDEN', message: '当前角色无权执行该操作' },
    )
  }

  private parseBody<T>(parsed: ParsedValue<T>, context: ScopeContext, action: string): T {
    return this.guard.parseBody(parsed, action, {
      userId: context.userId,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
    })
  }

  private denyProject(context: ScopeContext, action: string, projectId: string): never {
    return this.guard.deny(
      action,
      'project_not_found_or_unowned',
      {
        userId: context.userId,
        workspaceId: context.workspace.id,
        workbench: context.entitlement.workbench,
        projectId,
      },
      { code: 'PROJECT_FORBIDDEN', message: '项目不存在或无权访问' },
    )
  }

  private async requireScope(
    workspaceId: string,
    workbench: string,
    cookieHeader: string | undefined,
    action: string,
  ): Promise<ScopeContext> {
    const session = await this.identity.requireWorkbenchSession(cookieHeader)
    const store = await this.database.store()
    const userId = session.user.id
    const fields = { userId, workspaceId, workbench }
    if (!isWorkbenchKind(workbench)) this.denyWorkbench(action, 'invalid_workbench', fields)
    if (!isIdentifier(workspaceId)) this.denyWorkbench(action, 'workspace_missing', fields)
    const [workspace, entitlement, raw] = await Promise.all([
      store.workspaceById(workspaceId),
      store.entitlementFor(workspaceId, workbench),
      store.membershipFor(workspaceId, userId),
    ])
    if (!workspace) this.denyWorkbench(action, 'workspace_missing', fields)
    if (!entitlement) this.denyWorkbench(action, 'entitlement_missing', fields)
    const membership = await scopeMember(this.identity, raw, entitlement, {
      action,
      ...fields,
      cookieHeader,
      platform: session.user.role === 'platform_admin',
    })
    if (!membership) this.denyWorkbench(action, 'membership_missing', fields)
    noteTrace({ ...fields, ownerNamespace: entitlement.ownerNamespace })
    return { userId, store, membership, workspace, entitlement }
  }

  async authorizeScope(
    workspaceId: string,
    workbench: string,
    cookieHeader: string | undefined,
    action: string,
    writable = false,
  ): Promise<AuthorizedWorkbenchScope> {
    const context = await this.requireScope(workspaceId, workbench, cookieHeader, action)
    if (writable && !canWriteRole(context.membership.role)) this.denyRole(context, action)
    return {
      userId: context.userId,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
      ownerNamespace: context.entitlement.ownerNamespace,
      role: context.membership.role,
      canWrite: canWriteRole(context.membership.role),
    }
  }

  async authorizeProjectScope(
    input: {
      workspaceId: string
      workbench: string
      projectId: string
      cookieHeader: string | undefined
      action: string
    },
    writable = false,
  ): Promise<AuthorizedProjectScope> {
    const { workspaceId, workbench, projectId, cookieHeader, action } = input
    const context = await this.requireScope(workspaceId, workbench, cookieHeader, action)
    if (writable && !canWriteRole(context.membership.role)) this.denyRole(context, action)
    if (!isIdentifier(projectId)) this.denyProject(context, action, projectId)
    const project = await context.store.projectFor(
      context.workspace.id,
      context.entitlement.workbench,
      context.entitlement.ownerNamespace,
      projectId,
    )
    if (!project) this.denyProject(context, action, projectId)
    noteTrace({ projectId: project.id })
    return {
      userId: context.userId,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
      ownerNamespace: context.entitlement.ownerNamespace,
      role: context.membership.role,
      canWrite: canWriteRole(context.membership.role),
      project,
    }
  }

  async authorizeProject(
    input: {
      workspaceId: string
      workbench: string
      projectId: string
      cookieHeader: string | undefined
    },
    action: string,
    writable = false,
  ): Promise<AuthorizedWorkbenchScope & { projectId: string }> {
    const authorized = await this.authorizeProjectScope({ ...input, action }, writable)
    return {
      userId: authorized.userId,
      workspaceId: authorized.workspaceId,
      workbench: authorized.workbench,
      ownerNamespace: authorized.ownerNamespace,
      role: authorized.role,
      canWrite: authorized.canWrite,
      projectId: authorized.project.id,
    }
  }

  async listProjects(
    workspaceId: string,
    workbench: string,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const context = await this.requireScope(workspaceId, workbench, cookieHeader, 'read_projects')
    const projects = await context.store.projectsFor(
      context.workspace.id,
      context.entitlement.workbench,
      context.entitlement.ownerNamespace,
    )
    return {
      status: 200,
      body: {
        status: 'ok',
        workspace: { id: context.workspace.id, name: context.workspace.name },
        workbench: context.entitlement.workbench,
        label: WORKBENCH_LABELS[context.entitlement.workbench],
        ...capabilities(context.membership, context.entitlement),
        canWrite: canWriteRole(context.membership.role),
        projects: projects.map((project) => projectView(project, context.membership.role)),
      },
    }
  }

  async createProject(
    workspaceId: string,
    workbench: string,
    body: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const context = await this.requireScope(workspaceId, workbench, cookieHeader, 'create_project')
    if (!canWriteRole(context.membership.role)) this.denyRole(context, 'create_project')
    const creation = this.parseBody(parseProjectCreation(body, context), context, 'create_project')
    const project = await context.store.createProject({
      id: `prj_${randomUUID()}`,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
      ownerNamespace: context.entitlement.ownerNamespace,
      ...creation,
    })
    this.guard.log('access.audit', {
      outcome: 'ok',
      action: 'create_project',
      userId: context.userId,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
      projectId: project.id,
    })
    return {
      status: 201,
      body: { status: 'ok', project: projectView(project, context.membership.role) },
    }
  }

  async getProject(
    workspaceId: string,
    workbench: string,
    projectId: string,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const context = await this.requireScope(workspaceId, workbench, cookieHeader, 'read_project')
    if (!isIdentifier(projectId)) this.denyProject(context, 'read_project', projectId)
    const project = await context.store.projectFor(
      context.workspace.id,
      context.entitlement.workbench,
      context.entitlement.ownerNamespace,
      projectId,
    )
    if (!project) this.denyProject(context, 'read_project', projectId)
    return {
      status: 200,
      body: { status: 'ok', project: projectView(project, context.membership.role) },
    }
  }

  async updateProject(
    workspaceId: string,
    workbench: string,
    projectId: string,
    body: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const context = await this.requireScope(workspaceId, workbench, cookieHeader, 'update_project')
    if (!canWriteRole(context.membership.role)) this.denyRole(context, 'update_project')
    const name = this.parseBody(parseProjectNameBody(body), context, 'update_project')
    if (!isIdentifier(projectId)) this.denyProject(context, 'update_project', projectId)
    const project = await context.store.updateProjectName(
      context.workspace.id,
      context.entitlement.workbench,
      context.entitlement.ownerNamespace,
      projectId,
      name,
    )
    if (!project) this.denyProject(context, 'update_project', projectId)
    this.guard.log('access.audit', {
      outcome: 'ok',
      action: 'update_project',
      userId: context.userId,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
      projectId,
    })
    return {
      status: 200,
      body: { status: 'ok', project: projectView(project, context.membership.role) },
    }
  }

  private async runProbe(
    token: string,
    event: string,
    fields: Readonly<Record<string, unknown>>,
  ): Promise<AccessResult> {
    const platform = resolveApiConfig(process.env).platform
    const traceId = randomUUID()
    const response = await fetchPlatformProbe(platform, token, traceId)
    if (!response) {
      this.guard.log(event, { traceId, ...fields, outcome: 'unavailable' })
      throw new IdentityConfigError('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503)
    }
    const body = await readProbePayload(response)
    if (!probeResponseValid(response, body)) {
      this.guard.log(event, {
        traceId,
        ...fields,
        outcome: 'rejected',
        upstreamStatus: response.status,
      })
      const rejected = response.status === 401 || response.status === 403
      throw new IdentityConfigError(
        'PLATFORM_PROBE_FAILED',
        rejected ? '中台拒绝服务身份' : '中台探针响应异常',
        502,
      )
    }
    this.guard.log(event, {
      traceId,
      ...fields,
      outcome: 'ok',
      jti: jtiOf(body),
    })
    return { status: 200, body: probeResultBody(traceId, body) }
  }

  private requireJwtConfig(): NonNullable<ReturnType<IdentityService['serviceJwtConfig']>> {
    const config = this.identity.serviceJwtConfig()
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
    return config
  }

  async probeWorkbench(
    workspaceId: string,
    workbench: string,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const context = await this.requireScope(workspaceId, workbench, cookieHeader, 'probe_workbench')
    const config = this.requireJwtConfig()
    const { token } = createServiceToken(config, {
      ownerNamespace: context.entitlement.ownerNamespace,
      actorId: context.userId,
    })
    return this.runProbe(token, 'workbench.platform_probe', {
      userId: context.userId,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
    })
  }

  // 平台诊断只验证服务身份，不能授予或借用任何工作台的成员权限。
  async probePlatform(cookieHeader: string | undefined): Promise<AccessResult> {
    const { user } = await this.identity.requirePlatformAdminSession(cookieHeader)
    const { token } = createServiceToken(this.requireJwtConfig(), { actorId: user.id })
    return this.runProbe(token, 'platform.connection_probe', { userId: user.id })
  }

  async probeLegacy(cookieHeader: string | undefined): Promise<AccessResult> {
    const session = await this.identity.requireWorkbenchSession(cookieHeader)
    const config = this.requireJwtConfig()
    const store = await this.database.store()
    const entitlement = await store.entitlementByNamespace(config.ownerNamespace)
    if (!entitlement) {
      this.denyWorkbench('probe_legacy', 'entitlement_missing', {
        userId: session.user.id,
        workbench: config.ownerNamespace,
      })
    }
    const membership = forOpening(
      await store.membershipFor(entitlement.workspaceId, session.user.id),
      entitlement,
    )
    if (!membership) {
      this.denyWorkbench('probe_legacy', 'membership_missing', {
        userId: session.user.id,
        workspaceId: entitlement.workspaceId,
        workbench: entitlement.workbench,
      })
    }
    const { token } = createServiceToken(config)
    return this.runProbe(token, 'identity.platform_probe', {
      userId: session.user.id,
      workspaceId: entitlement.workspaceId,
      workbench: entitlement.workbench,
    })
  }
}
