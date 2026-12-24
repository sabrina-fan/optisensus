import type { ServiceJwtConfig } from './identity-config.js'
import {
  MP005_PATHS,
  type ModelAuthorizationInput,
  type ModelProfileCreateInput,
  type ModelProfileUpdateInput,
  type ModelPublishInput,
  type ModelRollbackInput,
} from './mp-005-contract.js'
import {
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
import { ModelGatewayTransport, responseInvalid, type ModelGatewayCaller } from './model-gateway-http.js'
import type { PlatformConfig } from './platform-readiness.js'

export class ModelConfigClient {
  private readonly transport: ModelGatewayTransport

  constructor(platform: PlatformConfig, tokenConfig: ServiceJwtConfig | undefined) {
    this.transport = new ModelGatewayTransport(platform, tokenConfig)
  }

  private async request(
    caller: ModelGatewayCaller,
    traceId: string,
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: unknown,
  ): Promise<{ readonly status: number; readonly payload: unknown }> {
    const { config } = this.transport.contextOf(caller)
    return this.transport.request(method, path, {
      scope: 'model.admin',
      caller,
      traceId,
      ...(body === undefined ? {} : { body }),
      headers: this.transport.identityHeaders(caller, config),
    })
  }

  async listProfiles(
    caller: ModelGatewayCaller,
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
    caller: ModelGatewayCaller,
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
    caller: ModelGatewayCaller,
    profileKey: string,
    traceId: string,
  ): Promise<ModelProfileAdminView> {
    const result = await this.request(caller, traceId, 'GET', MP005_PATHS.profile(profileKey))
    const profile = result.status === 200 ? parseProfileResponse(result.payload) : undefined
    if (profile === undefined) responseInvalid()
    return profile
  }

  async updateProfileDraft(
    caller: ModelGatewayCaller,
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
    caller: ModelGatewayCaller,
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
    caller: ModelGatewayCaller,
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
    caller: ModelGatewayCaller,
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
    caller: ModelGatewayCaller,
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
    caller: ModelGatewayCaller,
    profileKey: string,
    traceId: string,
  ): Promise<ModelVersionView[]> {
    const result = await this.request(caller, traceId, 'GET', MP005_PATHS.profileVersions(profileKey))
    const versions = result.status === 200 ? parseVersionsResponse(result.payload) : undefined
    if (versions === undefined) responseInvalid()
    return versions
  }

  async listCredentials(caller: ModelGatewayCaller, traceId: string): Promise<ModelCredentialView[]> {
    const result = await this.request(caller, traceId, 'GET', MP005_PATHS.credentials)
    const credentials = result.status === 200 ? parseCredentialsResponse(result.payload) : undefined
    if (credentials === undefined) responseInvalid()
    return credentials
  }
}
