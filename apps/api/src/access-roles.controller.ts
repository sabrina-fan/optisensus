import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { FastifyRequest, FastifyReply } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { AccessDatabaseService } from './access-database.service.js'
import { IdentityService } from './identity.service.js'
import { AccessError, accessFail, isIdentifier, parseWorkspaceSettingsBody } from './access-policy.js'
import { assign, assignment, fields, invalid, openings, toggle } from './access-roles.js'
import { logStructured } from './observability-log.js'
import type { WorkspaceTransaction, WorkspaceRecord } from './access-store.js'

const base = 'v1/workspaces/:workspaceId/roles'
type Action = 'opening' | 'assign' | 'read'
type Actor = { actorId: string; platform: boolean }

@Controller()
export class RolesController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccessDatabaseService) private readonly database: AccessDatabaseService,
  ) {}

  @Get('v1/admin/role-spaces')
  spaces(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return executeHttpResult(res, 'access.request_failed', async () => {
      await this.identity.requirePlatformAdminSession(requestHeader(req, 'cookie'))
      return {
        status: 200,
        body: { status: 'ok', workspaces: await (await this.database.store()).roleSpaces() },
      }
    })
  }

  @Post('v1/admin/role-spaces/lookup')
  lookup(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return executeHttpResult(res, 'access.request_failed', async () => {
      await this.identity.requirePlatformAdminSession(requestHeader(req, 'cookie'))
      const { email } = fields(req.body, ['email'])
      if (typeof email !== 'string' || !email.trim()) invalid()
      const user = await this.identity.findUserByEmail(email)
      if (!user) accessFail('ACCOUNT_NOT_FOUND', '账号不存在', 404, 'account_missing')
      return { status: 200, body: { status: 'ok', user: { id: user.id, name: user.name } } }
    })
  }

  @Post('v1/admin/role-spaces')
  create(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return executeHttpResult(res, 'access.request_failed', async () => {
      const actor = await this.identity.requirePlatformAdminSession(requestHeader(req, 'cookie'))
      const parsed = parseWorkspaceSettingsBody(req.body)
      if (!parsed.ok) invalid()
      const id = 'ws_' + randomUUID()
      await (await this.database.store()).createScopedWorkspace(id, parsed.value)
      logStructured('info', 'access.audit', {
        action: 'roles.create',
        actorId: actor.user.id,
        workspaceId: id,
        outcome: 'ok',
      })
      return { status: 201, body: { status: 'ok', workspace: { id, name: parsed.value } } }
    })
  }

  @Get(base)
  list(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.run(req, res, 'read')
  }
  @Post(base + '/opening')
  opening(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.run(req, res, 'opening')
  }
  @Post(base + '/assign')
  assign(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.run(req, res, 'assign')
  }

  private async apply(
    action: Action,
    tx: WorkspaceTransaction,
    w: WorkspaceRecord,
    { actorId, platform }: Actor,
    body: unknown,
  ) {
    if (action === 'read') return openings(tx, w, actorId, platform, this.identity)
    if (action === 'opening') return toggle(tx, w.id, body)
    return assign(tx, w.id, assignment(body), { actorId, platform }, this.identity)
  }

  private auditChange(
    { action, workspaceId, actorId }: { action: string; workspaceId: string; actorId: string },
    value: Awaited<ReturnType<RolesController['apply']>>,
  ) {
    if (!('workbench' in value)) return
    const { workbench, before, entitlementId } = value
    logStructured('info', 'access.audit', {
      action,
      workspaceId,
      actorId,
      workbench,
      before,
      entitlementId,
      ...('targetUserId' in value ? { targetUserId: value.targetUserId, role: value.role } : {}),
      outcome: 'ok',
    })
  }

  private run(req: FastifyRequest, res: FastifyReply, action: Action) {
    return executeHttpResult(res, 'access.request_failed', async () => {
      const workspaceId = routeParam(req, 'workspaceId')
      const cookie = requestHeader(req, 'cookie')
      const { user } = await this.identity.requireWorkbenchSession(cookie)
      const actor = { actorId: user.id, platform: user.role === 'platform_admin' }
      const audit = { action: 'roles.' + action, workspaceId, actorId: actor.actorId }
      try {
        if (!isIdentifier(workspaceId)) invalid()
        if (actor.platform || !(action === 'assign' || action === 'read'))
          await this.identity.requirePlatformAdminSession(cookie)
        const store = await this.database.store()
        const operation = async (tx: WorkspaceTransaction) => {
          const w = await tx.workspaceById(workspaceId)
          if (!w) accessFail('WORKSPACE_NOT_FOUND', '空间不存在', 404, 'workspace_missing')
          return this.apply(action, tx, w, actor, req.body)
        }
        if (action === 'read') return { status: 200, body: { status: 'ok', ...(await operation(store)) } }
        const outcome = await store.runWorkspaceTransaction(workspaceId, operation)
        if (!outcome.locked) accessFail('WORKSPACE_NOT_FOUND', '空间不存在', 404, 'workspace_missing')
        const value = outcome.value
        this.auditChange(audit, value)
        return { status: 200, body: { status: 'ok', ...value } }
      } catch (error) {
        const reason = error instanceof AccessError ? error.reason : 'request_failed'
        logStructured('info', 'access.audit', { ...audit, outcome: 'denied', reason })
        throw error
      }
    })
  }
}
