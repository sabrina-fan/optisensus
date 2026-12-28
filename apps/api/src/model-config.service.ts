import { prices, publishEstimate } from './model-config-price-actions.js'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { IdentityService } from './identity.service.js'
import { ModelConfigAdminKit, type PlatformAdminAuth } from './model-config-admin-kit.js'
import { credentialAuditSummary, profileAuditSummary } from './model-config-audit.js'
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
} from './mp-005-contract.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import type { ModelRoute } from './model-route.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type { PlatformAdminAuth } from './model-config-admin-kit.js'

@Injectable()
export class ModelConfigService {
  private readonly guard = new AccessGuard()
  private readonly kit: ModelConfigAdminKit

  constructor(
    @Inject(WorkbenchAccessService) workbench: WorkbenchAccessService,
    @Inject(IdentityService) identity: IdentityService,
    @Inject(ObservabilityRecorder) observability: ObservabilityRecorder,
  ) {
    this.kit = new ModelConfigAdminKit(this.guard, identity, workbench, observability)
  }

  private summaryOf = profileAuditSummary
  private credentialSummaryOf = credentialAuditSummary

  prices(auth: PlatformAdminAuth, query: Record<string, unknown>) {
    return prices(this.kit, auth, query)
  }
  publishEstimate(auth: PlatformAdminAuth, body: unknown) {
    return publishEstimate(this.kit, auth, body)
  }
  async listProfiles(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    query: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.list'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const parsed = this.kit.requireInput(parseCapabilitiesQuery(query), ctx, action)
    const profiles = await this.kit.mutate(ctx, action, undefined, () =>
      this.kit.client().listProfiles(this.kit.callerOf(ctx), parsed.purpose, this.kit.trace()),
    )
    this.kit.success(ctx, action, {
      resultSummary: { count: profiles.length },
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', profiles } }
  }

  async createProfile(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.create'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const input = this.kit.requireInput(parseProfileCreateBody(body), ctx, action)
    const profile = await this.kit.mutate(ctx, action, input.profileKey, () =>
      this.kit.client().createProfile(this.kit.callerOf(ctx), input, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
        profileKey: profile.profileKey,
        purpose: profile.purpose,
        modelId: profile.draft.modelId,
        version: profile.publishedVersion,
        digestInput: body,
        resultSummary: this.summaryOf(profile),
        durationMs: Date.now() - started,
      },
      profile.profileKey,
    )
    return { status: 201, body: { status: 'ok', profile } }
  }

  async getProfile(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
  ): Promise<AccessResult> {
    const action = 'models.profiles.read'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const profileKey = this.kit.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const profile = await this.kit.mutate(ctx, action, profileKey, () =>
      this.kit.client().getProfile(this.kit.callerOf(ctx), profileKey, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
        profileKey,
        purpose: profile.purpose,
        modelId: profile.draft.modelId,
        version: profile.publishedVersion,
        resultSummary: this.summaryOf(profile),
        durationMs: Date.now() - started,
      },
      profileKey,
    )
    return { status: 200, body: { status: 'ok', profile } }
  }

  async updateDraft(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.update'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const profileKey = this.kit.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const input = this.kit.requireInput(parseProfileUpdateBody(body), ctx, action, profileKey)
    const profile = await this.kit.mutate(ctx, action, profileKey, () =>
      this.kit.client().updateProfileDraft(this.kit.callerOf(ctx), profileKey, input, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
        profileKey,
        purpose: profile.purpose,
        modelId: profile.draft.modelId,
        version: profile.publishedVersion,
        digestInput: body,
        resultSummary: this.summaryOf(profile),
        durationMs: Date.now() - started,
      },
      profileKey,
    )
    return { status: 200, body: { status: 'ok', profile } }
  }

  async publishProfile(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.publish'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const profileKey = this.kit.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const input = this.kit.requireInput(parsePublishBody(body), ctx, action, profileKey)
    const result = await this.kit.mutate(ctx, action, profileKey, () =>
      this.kit.client().publishProfile(this.kit.callerOf(ctx), profileKey, input, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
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
      },
      profileKey,
    )
    return { status: 201, body: { status: 'ok', profile: result.profile, version: result.version } }
  }

  async rollbackProfile(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.rollback'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const profileKey = this.kit.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const input = this.kit.requireInput(parseRollbackBody(body), ctx, action, profileKey)
    const result = await this.kit.mutate(ctx, action, profileKey, () =>
      this.kit.client().rollbackProfile(this.kit.callerOf(ctx), profileKey, input, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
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
      },
      profileKey,
    )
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
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const profileKey = this.kit.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    this.kit.requireInput(isEmptyActionBody(body) ? true : undefined, ctx, action, profileKey)
    const profile = await this.kit.mutate(ctx, action, profileKey, () =>
      this.kit.client().setProfileEnabled(this.kit.callerOf(ctx), profileKey, enabled, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
        profileKey,
        purpose: profile.purpose,
        modelId: profile.draft.modelId,
        version: profile.publishedVersion,
        digestInput: body,
        resultSummary: { ...this.summaryOf(profile), decision: enabled ? 'enabled' : 'disabled' },
        durationMs: Date.now() - started,
      },
      profileKey,
    )
    return { status: 200, body: { status: 'ok', profile } }
  }

  async setAuthorization(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.profiles.authorization'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const profileKey = this.kit.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const input = this.kit.requireInput(parseAuthorizationBody(body), ctx, action, profileKey)
    const profile = await this.kit.mutate(ctx, action, profileKey, () =>
      this.kit.client().setProfileAuthorization(this.kit.callerOf(ctx), profileKey, input, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
        profileKey,
        purpose: profile.purpose,
        modelId: profile.draft.modelId,
        version: profile.publishedVersion,
        digestInput: body,
        resultSummary: this.summaryOf(profile),
        durationMs: Date.now() - started,
      },
      profileKey,
    )
    return { status: 200, body: { status: 'ok', profile } }
  }

  async listVersions(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    profileKeyValue: string,
  ): Promise<AccessResult> {
    const action = 'models.profiles.versions'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const profileKey = this.kit.requireInput(parseProfileKeyParam(profileKeyValue), ctx, action)
    const versions = await this.kit.mutate(ctx, action, profileKey, () =>
      this.kit.client().listVersions(this.kit.callerOf(ctx), profileKey, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
        profileKey,
        resultSummary: { count: versions.length },
        durationMs: Date.now() - started,
      },
      profileKey,
    )
    return { status: 200, body: { status: 'ok', versions } }
  }

  async listCredentials(auth: PlatformAdminAuth, route: ModelRoute | undefined): Promise<AccessResult> {
    const action = 'models.credentials.list'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const credentials = await this.kit.mutate(ctx, action, undefined, () =>
      this.kit.client().listCredentials(this.kit.callerOf(ctx), this.kit.trace()),
    )
    this.kit.success(ctx, action, {
      resultSummary: { count: credentials.length },
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { status: 'ok', credentials } }
  }

  async createCredential(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.credentials.create'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const input = this.kit.requireInput(parseCredentialCreateBody(body), ctx, action)
    const credential = await this.kit.mutate(ctx, action, input.alias, () =>
      this.kit.client().createCredential(this.kit.callerOf(ctx), input, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
        digestInput: {
          alias: input.alias,
          provider: input.provider,
          mode: input.mode,
          hasSecret: input.secret !== undefined,
        },
        resultSummary: this.credentialSummaryOf(credential),
        durationMs: Date.now() - started,
      },
      input.alias,
    )
    return { status: 201, body: { status: 'ok', credential } }
  }

  async rotateCredential(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    aliasValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.credentials.rotate'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const alias = this.kit.requireInput(parseAliasParam(aliasValue), ctx, action)
    const input = this.kit.requireInput(parseCredentialRotateBody(body), ctx, action, alias)
    const credential = await this.kit.mutate(ctx, action, alias, () =>
      this.kit.client().rotateCredential(this.kit.callerOf(ctx), alias, input, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
        digestInput: { alias, mode: input.mode, hasSecret: input.secret !== undefined },
        resultSummary: this.credentialSummaryOf(credential),
        durationMs: Date.now() - started,
      },
      alias,
    )
    return { status: 200, body: { status: 'ok', credential } }
  }

  async revokeCredential(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    aliasValue: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'models.credentials.revoke'
    const started = Date.now()
    const ctx = await this.kit.requirePlatformAdmin(auth, route, action)
    const alias = this.kit.requireInput(parseAliasParam(aliasValue), ctx, action)
    this.kit.requireInput(isEmptyActionBody(body) ? true : undefined, ctx, action, alias)
    const credential = await this.kit.mutate(ctx, action, alias, () =>
      this.kit.client().revokeCredential(this.kit.callerOf(ctx), alias, this.kit.trace()),
    )
    this.kit.success(
      ctx,
      action,
      {
        digestInput: { alias },
        resultSummary: this.credentialSummaryOf(credential),
        durationMs: Date.now() - started,
      },
      alias,
    )
    return { status: 200, body: { status: 'ok', credential } }
  }
}
