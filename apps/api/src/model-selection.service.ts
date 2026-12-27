import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { accessFail, canManageWorkspace, type AccessResult } from './access-policy.js'
import { AccessDatabaseService } from './access-database.service.js'
import { AccessGuard } from './access-guard.js'
import { PlatformGatewayService } from './platform-gateway.service.js'
import type { ModelRoute } from './model-route.js'
import {
  parseSelectionBody,
  parseSelectionPurpose,
  toSelectionView,
  validateSelectionParameters,
} from './model-selection.js'
import { isEmptyActionBody, platformTraceId } from './mp-005-contract.js'
import { currentTraceId } from './observability-context.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { requestDigestOf } from './observability-digest.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

@Injectable()
export class ModelSelectionService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
    @Inject(AccessDatabaseService) private readonly database: AccessDatabaseService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  private async authorizeManager(route: ModelRoute, action: string): Promise<AuthorizedWorkbenchScope> {
    const scope = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
    )
    if (!canManageWorkspace(scope.role)) {
      const fields = {
        userId: scope.userId,
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
      }
      this.guard.log('models.audit', { outcome: 'denied', action, reason: 'role_forbidden', ...fields })
      this.guard.deny(action, 'role_forbidden', fields, {
        code: 'ROLE_FORBIDDEN',
        message: '当前角色无权修改本工作台模型选择',
      })
    }
    return scope
  }

  async readSystemPrompts(route: ModelRoute, editSkills = false): Promise<AccessResult> {
    const scope = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      'models.system_prompts.read',
    )
    const store = await this.database.store()
    const { prompts, skills, options } = await store.icSystemPrompts.configuration(scope)
    const systemPrompts =
      editSkills && canManageWorkspace(scope.role) && skills.length
        ? { ...prompts, systemSkills: JSON.stringify(skills) }
        : prompts
    return {
      status: 200,
      body: { status: 'ok', systemPrompts, ...(options.length && { skillOptions: options }) },
    }
  }

  async saveSystemPrompts(route: ModelRoute, body: unknown): Promise<AccessResult> {
    const action = 'models.system_prompts.save'
    const scope = await this.authorizeManager(route, action)
    const store = await this.database.store()
    const systemPrompts = await store.icSystemPrompts.save(scope, body)
    this.guard.log('models.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
    })
    return { status: 200, body: { status: 'ok', systemPrompts } }
  }

  async selectedFor(
    scope: Pick<AuthorizedWorkbenchScope, 'workspaceId' | 'ownerNamespace'>,
    purpose: string,
  ) {
    const store = await this.database.store()
    const rows = await store.modelSelectionsFor(scope.workspaceId, scope.ownerNamespace)
    const match = rows.find((row) => row.purpose === purpose)
    return match ? toSelectionView(match) : undefined
  }

  async listSelections(route: ModelRoute): Promise<AccessResult> {
    const scope = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      'models.selections.list',
      false,
    )
    const store = await this.database.store()
    const rows = await store.modelSelectionsFor(scope.workspaceId, scope.ownerNamespace)
    return { status: 200, body: { status: 'ok', selections: rows.map(toSelectionView) } }
  }

  private async resolveValidatedParameters(
    scope: AuthorizedWorkbenchScope,
    purpose: string,
    profileKey: string,
    defaultParameters: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const profiles = await this.gateway.listCapabilities(
      {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
        projectId: '',
      },
      scope.userId,
      { purpose },
      platformTraceId(currentTraceId()),
    )
    const matched = profiles.find((item) => item.profileKey === profileKey)
    if (matched === undefined) {
      accessFail('MODEL_PROFILE_NOT_FOUND', '所选模型不存在或未发布', 404, 'model_profile_not_found')
    }
    if (!matched.available) {
      accessFail(
        matched.unavailableReason ?? 'MODEL_ACCESS_DENIED',
        '所选模型当前不可用或未授权',
        403,
        'model_unavailable',
      )
    }
    const clean = validateSelectionParameters(matched, defaultParameters)
    if (clean === undefined) {
      accessFail('MODEL_INVALID_PARAMETERS', '默认业务参数不合法', 400, 'invalid_parameters')
    }
    return clean
  }

  private async recordSelectionAudit(input: {
    scope: AuthorizedWorkbenchScope
    action: string
    purpose: string
    profileKey: string
    cleanParameters: Record<string, unknown>
    durationMs: number
  }): Promise<void> {
    const { scope, action, purpose, profileKey, cleanParameters, durationMs } = input
    this.guard.log('models.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      purpose,
      profileKey,
      durationMs,
    })
    await this.observability.record({
      scope: {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
      },
      category: 'audit',
      action,
      outcome: 'ok',
      actorId: scope.userId,
      resourceType: 'model_selection',
      resourceId: `${purpose}:${profileKey}`,
      requestDigest: requestDigestOf({ purpose, profileKey, defaultParameters: cleanParameters }),
      resultSummary: { purpose, profileKey },
      durationMs,
    })
  }

  async upsertSelection(route: ModelRoute, purposeRaw: string, body: unknown): Promise<AccessResult> {
    const action = 'models.selections.upsert'
    const started = Date.now()
    const scope = await this.authorizeManager(route, action)
    const purpose = parseSelectionPurpose(purposeRaw)
    const input = parseSelectionBody(body)
    if (purpose === undefined || input === undefined) {
      accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
    }
    const cleanParameters = await this.resolveValidatedParameters(
      scope,
      purpose,
      input.profileKey,
      input.defaultParameters,
    )
    const store = await this.database.store()
    const row = await store.upsertModelSelection({
      id: randomUUID(),
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      purpose,
      profileKey: input.profileKey,
      defaultParametersJson: JSON.stringify(cleanParameters),
      updatedByUserId: scope.userId,
      now: new Date(),
    })
    const selection = toSelectionView(row)
    await this.recordSelectionAudit({
      scope,
      action,
      purpose,
      profileKey: selection.profileKey,
      cleanParameters,
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', selection } }
  }

  async resetSelection(route: ModelRoute, purposeRaw: string, body: unknown): Promise<AccessResult> {
    const action = 'models.selections.reset'
    const scope = await this.authorizeManager(route, action)
    const purpose = parseSelectionPurpose(purposeRaw)
    if (purpose === undefined || !isEmptyActionBody(body)) {
      accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
    }
    const store = await this.database.store()
    await store.deleteModelSelection(scope.workspaceId, scope.ownerNamespace, purpose)
    this.guard.log('models.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      purpose,
    })
    return { status: 200, body: { status: 'ok', reset: true, purpose } }
  }
}
