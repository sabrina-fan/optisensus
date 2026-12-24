import { Inject, Injectable } from '@nestjs/common'
import { AccessError, canManageWorkspace, type AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { IdentityService } from './identity.service.js'
import { ModelConfigClient } from './model-config.client.js'
import type { ModelProfileAdminView } from './mp-005-admin-views.js'
import {
  isEmptyActionBody,
  parseAuthorizationBody,
  parseCapabilitiesQuery,
  parseProfileCreateBody,
  parseProfileKeyParam,
  parseProfileUpdateBody,
  parsePublishBody,
  parseRollbackBody,
  platformTraceId,
} from './mp-005-contract.js'
import { requestDigestOf } from './observability-digest.js'
import { currentTraceId } from './observability-context.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { resolveApiConfig } from './platform-readiness.js'
import type { ModelRoute } from './model-route.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

type AuditDetails = {
  profileKey?: string
  purpose?: string
  modelId?: string
  version?: number | null
  sourceVersion?: number | null
  changeSummary?: string | null
  requestBody?: unknown
  resultSummary: Record<string, unknown>
  durationMs: number
}

@Injectable()
export class ModelConfigService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  private async admin(route: ModelRoute, action: string): Promise<AuthorizedWorkbenchScope> {
    const scope = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
    )
    if (!canManageWorkspace(scope.role)) {
      this.guard.log('models.audit', {
        outcome: 'denied',
        action,
        reason: 'role_forbidden',
        userId: scope.userId,
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
      })
      this.guard.deny(
        action,
        'role_forbidden',
        { userId: scope.userId, workspaceId: scope.workspaceId, workbench: scope.workbench },
        { code: 'ROLE_FORBIDDEN', message: '当前角色无权执行该操作' },
      )
    }
    return scope
  }

  private fields(scope: AuthorizedWorkbenchScope): Record<string, unknown> {
    return { userId: scope.userId, workspaceId: scope.workspaceId, workbench: scope.workbench }
  }

  private requireInput<T>(
    value: T | undefined,
    scope: AuthorizedWorkbenchScope,
    action: string,
    profileKey?: string,
  ): T {
    if (value !== undefined) return value
    const fields = { ...this.fields(scope), ...(profileKey === undefined ? {} : { profileKey }) }
    this.guard.log('models.audit', {
      outcome: 'denied',
      action,
      reason: 'invalid_input',
      ...fields,
    })
    return this.guard.deny(action, 'invalid_input', fields, {
      code: 'INVALID_INPUT',
      message: '请求参数不合法',
      status: 400,
    })
  }

  private client(): ModelConfigClient {
    return new ModelConfigClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private trace(): string {
    return platformTraceId(currentTraceId())
  }

  private callerOf(scope: AuthorizedWorkbenchScope) {
    return { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  }

  private async mutate<T>(
    scope: AuthorizedWorkbenchScope,
    action: string,
    profileKey: string | undefined,
    body: unknown,
    operation: () => Promise<T>,
  ): Promise<T> {
    const started = Date.now()
    try {
      return await operation()
    } catch (error) {
      if (!(error instanceof AccessError)) throw error
      const fields = {
        ...this.fields(scope),
        ...(profileKey === undefined ? {} : { profileKey }),
      }
      this.guard.log('models.audit', {
        outcome: 'denied',
        action,
        reason: error.reason,
        code: error.code,
        ...fields,
        durationMs: Date.now() - started,
      })
      this.guard.log('access.decision', {
        outcome: 'denied',
        action,
        reason: error.reason,
        code: error.code,
        ...fields,
      })
      await this.observability.record({
        scope: {
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          workbench: scope.workbench,
        },
        category: 'error',
        action,
        outcome: 'error',
        actorId: scope.userId,
        resourceType: profileKey === undefined ? null : 'model_profile',
        resourceId: profileKey ?? null,
        requestDigest: body === undefined ? null : requestDigestOf(body),
        errorCode: error.code,
        durationMs: Date.now() - started,
      })
      throw error
    }
  }

  private async auditSuccess(
    scope: AuthorizedWorkbenchScope,
    action: string,
    details: AuditDetails,
  ): Promise<void> {
    const log: Record<string, unknown> = {
      outcome: 'ok',
      action,
      ...this.fields(scope),
      durationMs: details.durationMs,
    }
    const optional = {
      profileKey: details.profileKey,
      purpose: details.purpose,
      modelId: details.modelId,
      version: details.version,
      sourceVersion: details.sourceVersion,
      changeSummary: details.changeSummary,
    }
    for (const [key, value] of Object.entries(optional)) {
      if (value !== undefined && value !== null) log[key] = value
    }
    this.guard.log('models.audit', log)
    if (details.profileKey === undefined) return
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
      resourceType: 'model_profile',
      resourceId: details.profileKey,
      resourceVersion: details.version ?? null,
      requestDigest: details.requestBody === undefined ? null : requestDigestOf(details.requestBody),
      resultSummary: details.resultSummary,
      durationMs: details.durationMs,
    })
  }

  private summaryOf(profile: ModelProfileAdminView): Record<string, unknown> {
    return {
      name: profile.displayName,
      version: profile.publishedVersion,
      authorizationState: profile.authorization.state,
    }
  }

  async listProfiles(route: ModelRoute, query: unknown): Promise<AccessResult> {
    const action = 'models.profiles.list'
    const scope = await this.admin(route, action)
    const parsed = this.requireInput(parseCapabilitiesQuery(query), scope, action)
    const profiles = await this.client().listProfiles(this.callerOf(scope), parsed.purpose, this.trace())
    return { status: 200, body: { status: 'ok', profiles } }
  }

  async createProfile(route: ModelRoute, body: unknown): Promise<AccessResult> {
    const action = 'models.profiles.create'
    const scope = await this.admin(route, action)
    const input = this.requireInput(parseProfileCreateBody(body), scope, action)
    const started = Date.now()
    const profile = await this.mutate(scope, action, input.profileKey, body, () =>
      this.client().createProfile(this.callerOf(scope), input, this.trace()),
    )
    await this.auditSuccess(scope, action, {
      profileKey: profile.profileKey,
      purpose: profile.purpose,
      modelId: profile.draft.modelId,
      version: profile.publishedVersion,
      requestBody: body,
      resultSummary: this.summaryOf(profile),
      durationMs: Date.now() - started,
    })
    return { status: 201, body: { status: 'ok', profile } }
  }

  async getProfile(route: ModelRoute, profileKeyValue: string): Promise<AccessResult> {
    const action = 'models.profiles.read'
    const scope = await this.admin(route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), scope, action)
    const profile = await this.client().getProfile(this.callerOf(scope), profileKey, this.trace())
    return { status: 200, body: { status: 'ok', profile } }
  }

  async updateDraft(route: ModelRoute, profileKeyValue: string, body: unknown): Promise<AccessResult> {
    const action = 'models.profiles.update'
    const scope = await this.admin(route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), scope, action)
    const input = this.requireInput(parseProfileUpdateBody(body), scope, action, profileKey)
    const started = Date.now()
    const profile = await this.mutate(scope, action, profileKey, body, () =>
      this.client().updateProfileDraft(this.callerOf(scope), profileKey, input, this.trace()),
    )
    await this.auditSuccess(scope, action, {
      profileKey,
      purpose: profile.purpose,
      modelId: profile.draft.modelId,
      version: profile.publishedVersion,
      requestBody: body,
      resultSummary: this.summaryOf(profile),
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', profile } }
  }

  async publishProfile(route: ModelRoute, profileKeyValue: string, body: unknown): Promise<AccessResult> {
    const action = 'models.profiles.publish'
    const scope = await this.admin(route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), scope, action)
    const input = this.requireInput(parsePublishBody(body), scope, action, profileKey)
    const started = Date.now()
    const result = await this.mutate(scope, action, profileKey, body, () =>
      this.client().publishProfile(this.callerOf(scope), profileKey, input, this.trace()),
    )
    await this.auditSuccess(scope, action, {
      profileKey,
      purpose: result.profile.purpose,
      modelId: result.version.config.modelId,
      version: result.version.version,
      sourceVersion: result.version.sourceVersion,
      changeSummary: result.version.changeSummary,
      requestBody: body,
      resultSummary: {
        ...this.summaryOf(result.profile),
        version: result.version.version,
        sourceVersion: result.version.sourceVersion,
      },
      durationMs: Date.now() - started,
    })
    return { status: 201, body: { status: 'ok', profile: result.profile, version: result.version } }
  }

  async rollbackProfile(route: ModelRoute, profileKeyValue: string, body: unknown): Promise<AccessResult> {
    const action = 'models.profiles.rollback'
    const scope = await this.admin(route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), scope, action)
    const input = this.requireInput(parseRollbackBody(body), scope, action, profileKey)
    const started = Date.now()
    const result = await this.mutate(scope, action, profileKey, body, () =>
      this.client().rollbackProfile(this.callerOf(scope), profileKey, input, this.trace()),
    )
    await this.auditSuccess(scope, action, {
      profileKey,
      purpose: result.profile.purpose,
      modelId: result.version.config.modelId,
      version: result.version.version,
      sourceVersion: result.version.sourceVersion,
      changeSummary: result.version.changeSummary,
      requestBody: body,
      resultSummary: {
        ...this.summaryOf(result.profile),
        version: result.version.version,
        sourceVersion: result.version.sourceVersion,
      },
      durationMs: Date.now() - started,
    })
    return { status: 201, body: { status: 'ok', profile: result.profile, version: result.version } }
  }

  async setEnabled(
    route: ModelRoute,
    profileKeyValue: string,
    enabled: boolean,
    body: unknown,
  ): Promise<AccessResult> {
    const action = enabled ? 'models.profiles.enable' : 'models.profiles.disable'
    const scope = await this.admin(route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), scope, action)
    this.requireInput(isEmptyActionBody(body) ? true : undefined, scope, action, profileKey)
    const started = Date.now()
    const profile = await this.mutate(scope, action, profileKey, body, () =>
      this.client().setProfileEnabled(this.callerOf(scope), profileKey, enabled, this.trace()),
    )
    await this.auditSuccess(scope, action, {
      profileKey,
      purpose: profile.purpose,
      modelId: profile.draft.modelId,
      version: profile.publishedVersion,
      requestBody: body,
      resultSummary: { ...this.summaryOf(profile), decision: enabled ? 'enabled' : 'disabled' },
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', profile } }
  }

  async setAuthorization(route: ModelRoute, profileKeyValue: string, body: unknown): Promise<AccessResult> {
    const action = 'models.profiles.authorization'
    const scope = await this.admin(route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), scope, action)
    const input = this.requireInput(parseAuthorizationBody(body), scope, action, profileKey)
    const started = Date.now()
    const profile = await this.mutate(scope, action, profileKey, body, () =>
      this.client().setProfileAuthorization(this.callerOf(scope), profileKey, input, this.trace()),
    )
    await this.auditSuccess(scope, action, {
      profileKey,
      purpose: profile.purpose,
      modelId: profile.draft.modelId,
      version: profile.publishedVersion,
      requestBody: body,
      resultSummary: this.summaryOf(profile),
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', profile } }
  }

  async listVersions(route: ModelRoute, profileKeyValue: string): Promise<AccessResult> {
    const action = 'models.profiles.versions'
    const scope = await this.admin(route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), scope, action)
    const versions = await this.client().listVersions(this.callerOf(scope), profileKey, this.trace())
    return { status: 200, body: { status: 'ok', versions } }
  }

  async listCredentials(route: ModelRoute): Promise<AccessResult> {
    const action = 'models.credentials.list'
    const scope = await this.admin(route, action)
    const credentials = await this.client().listCredentials(this.callerOf(scope), this.trace())
    return { status: 200, body: { status: 'ok', credentials } }
  }
}
