import { priceHistory, type Estimate } from './model-config-prices.js'
import { parseEnvelope } from './mp-005-views.js'
import { platformProblemCode } from './platform-upstream-failures.js'
import { accessFail } from './access-policy.js'
import { IdentityConfigError, type PlatformAdminJwtConfig } from './identity-config.js'
import {
  MP005_CATALOG_ACCEPT,
  MP005_PATHS,
  platformTraceId,
  type ModelAuthorizationInput,
  type ModelCredentialCreateInput,
  type ModelCredentialRotateInput,
  type ModelProfileCreateInput,
  type ModelProfileUpdateInput,
  type ModelPublishInput,
  type ModelRollbackInput,
} from './mp-005-contract.js'
import {
  parseCredentialResponse,
  parseCredentialsResponse,
  parseProfileResponse,
  parseProfilesResponse,
  parsePublishResponse,
  parseVersionsResponse,
  type ModelCredentialView,
  type ModelProfileAdminView,
  type ModelPublishResultView,
  type ModelVersionView,
} from './mp-005-admin-views.js'
import { modelRoute, checkModelVersion, failModelUpstream, responseInvalid } from './model-gateway-http.js'
import { platformRequestTimeoutMs, type PlatformConfig } from './platform-readiness.js'
import { createServiceToken } from './service-token.js'

export type PlatformAdminCaller = {
  readonly actorId: string
  readonly ownerNamespace?: string
}

function rejectPriceConflict(path: string, status: number, payload: unknown) {
  if (path === MP005_PATHS.costPrices && status === 409) {
    const code = platformProblemCode(payload)
    if (code === 'PRICE_CONFLICT' || code === 'ACCOUNT_LIMIT_CONFLICT')
      accessFail(code, '价格版本、生效时间或账户上限冲突', 409, 'price_conflict')
  }
}
export class ModelConfigClient {
  private readonly platform: PlatformConfig
  private readonly adminConfig: PlatformAdminJwtConfig | undefined

  constructor(platform: PlatformConfig, adminConfig: PlatformAdminJwtConfig | undefined) {
    this.platform = platform
    this.adminConfig = adminConfig
  }

  private requireConfig(): PlatformAdminJwtConfig {
    const config = this.adminConfig
    if (!config || config.environment === undefined || config.environment.length === 0) {
      throw new IdentityConfigError(
        'PLATFORM_ADMIN_IDENTITY_NOT_CONFIGURED',
        '平台管理员服务身份未配置独立密钥、clientId 或运行环境',
        503,
      )
    }
    if (config.scope !== 'model.admin') {
      throw new IdentityConfigError(
        'PLATFORM_ADMIN_SCOPE_INVALID',
        '平台管理员服务身份仅允许 model.admin 作用域',
        500,
      )
    }
    return config
  }

  private async request(
    caller: PlatformAdminCaller,
    traceId: string,
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: unknown,
  ): Promise<{ readonly status: number; readonly payload: unknown }> {
    const config = this.requireConfig()
    const resolvedTrace = platformTraceId(traceId)
    const namespace = caller.ownerNamespace ?? config.ownerNamespace
    const route = modelRoute(this.platform, path, body)
    const { token } = createServiceToken(config, {
      ...route.claims,
      ownerNamespace: namespace,
      actorId: caller.actorId,
      scope: 'model.admin',
    })
    const headers: Record<string, string> = {
      Accept: path.startsWith(MP005_PATHS.profiles) ? MP005_CATALOG_ACCEPT : 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Trace-Id': resolvedTrace,
      'X-Tenant-ID': config.tenantId,
      'X-Namespace': namespace,
      'X-Actor-ID': caller.actorId,
      'X-Catalog-Client-Id': config.catalogClientId,
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    let response: Response
    try {
      response = await fetch(`${this.platform.baseUrl}${route.path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: 'error',
        signal: AbortSignal.timeout(platformRequestTimeoutMs(this.platform)),
      })
    } catch {
      accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
    }
    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      responseInvalid()
    }
    rejectPriceConflict(path, response.status, payload)
    if (!response.ok) failModelUpstream(response.status, payload, 'validation')
    checkModelVersion(payload, route.version)
    return { status: response.status, payload }
  }

  async prices(caller: PlatformAdminCaller, profileKey: string, traceId: string) {
    const result = await this.request(
      caller,
      traceId,
      'GET',
      MP005_PATHS.costPrices + '?profileKey=' + encodeURIComponent(profileKey),
    )
    const history = priceHistory(result.payload, profileKey)
    if (result.status !== 200 || !history) responseInvalid()
    return history
  }

  async publishEstimate(caller: PlatformAdminCaller, input: Estimate, traceId: string) {
    const result = await this.request(caller, traceId, 'POST', MP005_PATHS.costPrices, input)
    if (result.status !== 200 || parseEnvelope(result.payload)?.priceVersion !== input.priceVersion)
      responseInvalid()
  }

  async listProfiles(
    caller: PlatformAdminCaller,
    purpose: string | undefined,
    traceId: string,
  ): Promise<ModelProfileAdminView[]> {
    const search = purpose === undefined ? '' : `?purpose=${encodeURIComponent(purpose)}`
    const result = await this.request(caller, traceId, 'GET', `${MP005_PATHS.profiles}${search}`)
    const profiles = result.status === 200 ? parseProfilesResponse(result.payload) : undefined
    if (profiles === undefined) responseInvalid()
    return profiles
  }

  async createProfile(
    caller: PlatformAdminCaller,
    input: ModelProfileCreateInput,
    traceId: string,
  ): Promise<ModelProfileAdminView> {
    const body = {
      profileKey: input.profileKey,
      purpose: input.purpose,
      ...(input.displayName === undefined ? {} : { displayName: input.displayName }),
      config: input.config,
    }
    const result = await this.request(caller, traceId, 'POST', MP005_PATHS.profiles, body)
    const profile = result.status === 201 ? parseProfileResponse(result.payload) : undefined
    if (profile === undefined) responseInvalid()
    return profile
  }

  async getProfile(
    caller: PlatformAdminCaller,
    profileKey: string,
    traceId: string,
  ): Promise<ModelProfileAdminView> {
    const result = await this.request(caller, traceId, 'GET', MP005_PATHS.profile(profileKey))
    const profile = result.status === 200 ? parseProfileResponse(result.payload) : undefined
    if (profile === undefined) responseInvalid()
    return profile
  }

  async updateProfileDraft(
    caller: PlatformAdminCaller,
    profileKey: string,
    input: ModelProfileUpdateInput,
    traceId: string,
  ): Promise<ModelProfileAdminView> {
    const result = await this.request(caller, traceId, 'PUT', MP005_PATHS.profile(profileKey), input)
    const profile = result.status === 200 ? parseProfileResponse(result.payload) : undefined
    if (profile === undefined) responseInvalid()
    return profile
  }

  async publishProfile(
    caller: PlatformAdminCaller,
    profileKey: string,
    input: ModelPublishInput,
    traceId: string,
  ): Promise<ModelPublishResultView> {
    const result = await this.request(caller, traceId, 'POST', MP005_PATHS.profilePublish(profileKey), input)
    const published = result.status === 201 ? parsePublishResponse(result.payload) : undefined
    if (published === undefined) responseInvalid()
    return published
  }

  async rollbackProfile(
    caller: PlatformAdminCaller,
    profileKey: string,
    input: ModelRollbackInput,
    traceId: string,
  ): Promise<ModelPublishResultView> {
    const result = await this.request(caller, traceId, 'POST', MP005_PATHS.profileRollback(profileKey), input)
    const published = result.status === 201 ? parsePublishResponse(result.payload) : undefined
    if (published === undefined) responseInvalid()
    return published
  }

  async setProfileEnabled(
    caller: PlatformAdminCaller,
    profileKey: string,
    enabled: boolean,
    traceId: string,
  ): Promise<ModelProfileAdminView> {
    const path = enabled ? MP005_PATHS.profileEnable(profileKey) : MP005_PATHS.profileDisable(profileKey)
    const result = await this.request(caller, traceId, 'POST', path, {})
    const profile = result.status === 200 ? parseProfileResponse(result.payload) : undefined
    if (profile === undefined) responseInvalid()
    return profile
  }

  async setProfileAuthorization(
    caller: PlatformAdminCaller,
    profileKey: string,
    input: ModelAuthorizationInput,
    traceId: string,
  ): Promise<ModelProfileAdminView> {
    const result = await this.request(
      caller,
      traceId,
      'POST',
      MP005_PATHS.profileAuthorization(profileKey),
      input,
    )
    const profile = result.status === 200 ? parseProfileResponse(result.payload) : undefined
    if (profile === undefined) responseInvalid()
    return profile
  }

  async listVersions(
    caller: PlatformAdminCaller,
    profileKey: string,
    traceId: string,
  ): Promise<ModelVersionView[]> {
    const result = await this.request(caller, traceId, 'GET', MP005_PATHS.profileVersions(profileKey))
    const versions = result.status === 200 ? parseVersionsResponse(result.payload) : undefined
    if (versions === undefined) responseInvalid()
    return versions
  }

  async listCredentials(caller: PlatformAdminCaller, traceId: string): Promise<ModelCredentialView[]> {
    const result = await this.request(caller, traceId, 'GET', MP005_PATHS.credentials)
    const credentials = result.status === 200 ? parseCredentialsResponse(result.payload) : undefined
    if (credentials === undefined) responseInvalid()
    return credentials
  }

  async createCredential(
    caller: PlatformAdminCaller,
    input: ModelCredentialCreateInput,
    traceId: string,
  ): Promise<ModelCredentialView> {
    const result = await this.request(caller, traceId, 'POST', MP005_PATHS.credentials, input)
    const credential = result.status === 201 ? parseCredentialResponse(result.payload) : undefined
    if (credential === undefined) responseInvalid()
    return credential
  }

  async rotateCredential(
    caller: PlatformAdminCaller,
    alias: string,
    input: ModelCredentialRotateInput,
    traceId: string,
  ): Promise<ModelCredentialView> {
    const result = await this.request(caller, traceId, 'POST', MP005_PATHS.credentialRotate(alias), input)
    const credential = result.status === 200 ? parseCredentialResponse(result.payload) : undefined
    if (credential === undefined) responseInvalid()
    return credential
  }

  async revokeCredential(
    caller: PlatformAdminCaller,
    alias: string,
    traceId: string,
  ): Promise<ModelCredentialView> {
    const result = await this.request(caller, traceId, 'POST', MP005_PATHS.credentialRevoke(alias), {})
    const credential = result.status === 200 ? parseCredentialResponse(result.payload) : undefined
    if (credential === undefined) responseInvalid()
    return credential
  }
}
