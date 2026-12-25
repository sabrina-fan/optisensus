import { Inject, Injectable } from '@nestjs/common'
import { AccessError, type AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { IdentityService } from './identity.service.js'
import { ModelConfigClient, type PlatformAdminCaller } from './model-config.client.js'
import {
  buildModelConfigAuditLog,
  credentialAuditSummary,
  denyWorkbenchModelAdmin,
  profileAuditSummary,
  type ModelConfigAuditDetails,
} from './model-config-audit.js'
import {
  isEmptyActionBody,
  parseAliasParam,
  parseAuthorizationBody,
  parseCapabilitiesQuery,
  parseCredentialCreateBody,
  parseCredentialRotateBody,
  parseProfileCreateBody,
  parseProfileKeyParam,
  parseProfileUpdateBody,
  parsePublishBody,
  parseRollbackBody,
  platformTraceId,
} from './mp-005-contract.js'
import { currentTraceId } from './observability-context.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { resolveApiConfig } from './platform-readiness.js'
import type { ModelRoute } from './model-route.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type PlatformAdminAuth = {
  readonly authorization: string | undefined
  readonly adminHeader: string | undefined
  readonly cookieHeader: string | undefined
}

type AdminActorContext = {
  readonly actorId: string
  readonly workspaceId?: string
  readonly workbench?: string
  readonly ownerNamespace?: string
}

const PLATFORM_ADMIN_ACTOR_ID = 'platform-admin'

@Injectable()
export class ModelConfigService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  private async requirePlatformAdmin(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    action: string,
  ): Promise<AdminActorContext> {
    if (this.identity.hasAdminCredential(auth.authorization, auth.adminHeader)) {
      this.identity.requireAdmin(auth.authorization, auth.adminHeader)
      return { actorId: PLATFORM_ADMIN_ACTOR_ID }
    }
    return denyWorkbenchModelAdmin({
      guard: this.guard,
      workbench: this.workbench,
      observability: this.observability,
      cookieHeader: auth.cookieHeader,
      route,
      action,
    })
  }

  private requireInput<T>(
    value: T | undefined,
    context: AdminActorContext,
    action: string,
    resourceId?: string,
  ): T {
    if (value !== undefined) return value
    this.guard.log('models.audit', {
      outcome: 'denied',
      action,
      reason: 'invalid_input',
      actorId: context.actorId,
      ...(resourceId === undefined ? {} : { resourceId }),
    })
    return this.guard.deny(
      action,
      'invalid_input',
      { actorId: context.actorId, ...(resourceId === undefined ? {} : { resourceId }) },
      { code: 'INVALID_INPUT', message: '请求参数不合法', status: 400 },
    )
  }

  private client(): ModelConfigClient {
    return new ModelConfigClient(
      resolveApiConfig(process.env).platform,
      this.identity.platformAdminJwtConfig(),
    )
  }

  private trace(): string {
    return platformTraceId(currentTraceId())
  }

  private callerOf(context: AdminActorContext): PlatformAdminCaller {
    return { actorId: context.actorId }
  }

  private async mutate<T>(
    context: AdminActorContext,
    action: string,
    resourceId: string | undefined,
    operation: () => Promise<T>,
  ): Promise<T> {
    const started = Date.now()
    try {
      return await operation()
    } catch (error) {
      if (!(error instanceof AccessError)) throw error
      this.guard.log('models.audit', {
        outcome: 'denied',
        action,
        reason: error.reason,
        code: error.code,
        actorId: context.actorId,
        ...(resourceId === undefined ? {} : { resourceId }),
        durationMs: Date.now() - started,
      })
      throw error
    }
  }

  private auditSuccess(context: AdminActorContext, action: string, details: ModelConfigAuditDetails): void {
    this.guard.log('models.audit', buildModelConfigAuditLog(context.actorId, action, details))
  }

  private summaryOf = profileAuditSummary
  private credentialSummaryOf = credentialAuditSummary

  async listProfiles(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    query: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.list'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const parsed = this.requireInput(parseCapabilitiesQuery(query), ctx, action)
    const profiles = await this.client().listProfiles(this.callerOf(ctx), parsed.purpose, this.trace())
    return { status: 200, body: { status: 'ok', profiles } }
  }

  async createProfile(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.create'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const input = this.requireInput(parseProfileCreateBody(body), ctx, action)
    const started = Date.now()
    const profile = await this.mutate(ctx, action, input.profileKey, () =>
      this.client().createProfile(this.callerOf(ctx), input, this.trace()),
    )
    this.auditSuccess(ctx, action, {
      profileKey: profile.profileKey,
      purpose: profile.purpose,
      modelId: profile.draft.modelId,
      version: profile.publishedVersion,
      digestInput: body,
      resultSummary: this.summaryOf(profile),
      durationMs: Date.now() - started,
    })
    return { status: 201, body: { status: 'ok', profile } }
  }

  async getProfile(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
  ): Promise<AccessResult> {
    const action = 'models.profiles.read'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const profile = await this.client().getProfile(this.callerOf(ctx), profileKey, this.trace())
    return { status: 200, body: { status: 'ok', profile } }
  }

  async updateDraft(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.update'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const input = this.requireInput(parseProfileUpdateBody(body), ctx, action, profileKey)
    const started = Date.now()
    const profile = await this.mutate(ctx, action, profileKey, () =>
      this.client().updateProfileDraft(this.callerOf(ctx), profileKey, input, this.trace()),
    )
    this.auditSuccess(ctx, action, {
      profileKey,
      purpose: profile.purpose,
      modelId: profile.draft.modelId,
      version: profile.publishedVersion,
      digestInput: body,
      resultSummary: this.summaryOf(profile),
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', profile } }
  }

  async publishProfile(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.publish'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const input = this.requireInput(parsePublishBody(body), ctx, action, profileKey)
    const started = Date.now()
    const result = await this.mutate(ctx, action, profileKey, () =>
      this.client().publishProfile(this.callerOf(ctx), profileKey, input, this.trace()),
    )
    this.auditSuccess(ctx, action, {
      profileKey,
      purpose: result.profile.purpose,
      modelId: result.version.config.modelId,
      version: result.version.version,
      sourceVersion: result.version.sourceVersion,
      changeSummary: result.version.changeSummary,
      digestInput: body,
      resultSummary: {
        ...this.summaryOf(result.profile),
        version: result.version.version,
        sourceVersion: result.version.sourceVersion,
      },
      durationMs: Date.now() - started,
    })
    return { status: 201, body: { status: 'ok', profile: result.profile, version: result.version } }
  }

  async rollbackProfile(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.rollback'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const input = this.requireInput(parseRollbackBody(body), ctx, action, profileKey)
    const started = Date.now()
    const result = await this.mutate(ctx, action, profileKey, () =>
      this.client().rollbackProfile(this.callerOf(ctx), profileKey, input, this.trace()),
    )
    this.auditSuccess(ctx, action, {
      profileKey,
      purpose: result.profile.purpose,
      modelId: result.version.config.modelId,
      version: result.version.version,
      sourceVersion: result.version.sourceVersion,
      changeSummary: result.version.changeSummary,
      digestInput: body,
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
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
    enabled: boolean,
    body: unknown,
  ): Promise<AccessResult> {
    const action = enabled ? 'models.profiles.enable' : 'models.profiles.disable'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    this.requireInput(isEmptyActionBody(body) ? true : undefined, ctx, action, profileKey)
    const started = Date.now()
    const profile = await this.mutate(ctx, action, profileKey, () =>
      this.client().setProfileEnabled(this.callerOf(ctx), profileKey, enabled, this.trace()),
    )
    this.auditSuccess(ctx, action, {
      profileKey,
      purpose: profile.purpose,
      modelId: profile.draft.modelId,
      version: profile.publishedVersion,
      digestInput: body,
      resultSummary: { ...this.summaryOf(profile), decision: enabled ? 'enabled' : 'disabled' },
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', profile } }
  }

  async setAuthorization(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.authorization'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const input = this.requireInput(parseAuthorizationBody(body), ctx, action, profileKey)
    const started = Date.now()
    const profile = await this.mutate(ctx, action, profileKey, () =>
      this.client().setProfileAuthorization(this.callerOf(ctx), profileKey, input, this.trace()),
    )
    this.auditSuccess(ctx, action, {
      profileKey,
      purpose: profile.purpose,
      modelId: profile.draft.modelId,
      version: profile.publishedVersion,
      digestInput: body,
      resultSummary: this.summaryOf(profile),
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', profile } }
  }

  async listVersions(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
  ): Promise<AccessResult> {
    const action = 'models.profiles.versions'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const profileKey = this.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const versions = await this.client().listVersions(this.callerOf(ctx), profileKey, this.trace())
    return { status: 200, body: { status: 'ok', versions } }
  }

  async listCredentials(auth: PlatformAdminAuth, route: ModelRoute | undefined): Promise<AccessResult> {
    const action = 'models.credentials.list'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const credentials = await this.client().listCredentials(this.callerOf(ctx), this.trace())
    return { status: 200, body: { status: 'ok', credentials } }
  }

  async createCredential(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.credentials.create'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const input = this.requireInput(parseCredentialCreateBody(body), ctx, action)
    const started = Date.now()
    const credential = await this.mutate(ctx, action, input.alias, () =>
      this.client().createCredential(this.callerOf(ctx), input, this.trace()),
    )
    this.auditSuccess(ctx, action, {
      digestInput: {
        alias: input.alias,
        provider: input.provider,
        mode: input.mode,
        hasSecret: input.secret !== undefined,
      },
      resultSummary: this.credentialSummaryOf(credential),
      durationMs: Date.now() - started,
    })
    return { status: 201, body: { status: 'ok', credential } }
  }

  async rotateCredential(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    aliasValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.credentials.rotate'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const alias = this.requireInput(parseAliasParam(aliasValue), ctx, action)
    const input = this.requireInput(parseCredentialRotateBody(body), ctx, action, alias)
    const started = Date.now()
    const credential = await this.mutate(ctx, action, alias, () =>
      this.client().rotateCredential(this.callerOf(ctx), alias, input, this.trace()),
    )
    this.auditSuccess(ctx, action, {
      digestInput: { alias, mode: input.mode, hasSecret: input.secret !== undefined },
      resultSummary: this.credentialSummaryOf(credential),
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', credential } }
  }

  async revokeCredential(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    aliasValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.credentials.revoke'
    const ctx = await this.requirePlatformAdmin(auth, route, action)
    const alias = this.requireInput(parseAliasParam(aliasValue), ctx, action)
    this.requireInput(isEmptyActionBody(body) ? true : undefined, ctx, action, alias)
    const started = Date.now()
    const credential = await this.mutate(ctx, action, alias, () =>
      this.client().revokeCredential(this.callerOf(ctx), alias, this.trace()),
    )
    this.auditSuccess(ctx, action, {
      digestInput: { alias },
      resultSummary: this.credentialSummaryOf(credential),
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', credential } }
  }
}
