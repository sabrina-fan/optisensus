import type { SimProfile, SimProfileConfig } from './mp-005-simulator-types.mts'

export function authorizationOf(profile: SimProfile, nowMs: number) {
  const expired =
    profile.authorizationExpiresAt !== null && Date.parse(profile.authorizationExpiresAt) <= nowMs
  return {
    expired,
    view: {
      state: profile.authorizationState,
      authorized: profile.authorizationState === 'active' && !expired,
      expiresAt: profile.authorizationExpiresAt,
    },
  }
}

export function capabilityView(
  profile: SimProfile,
  config: SimProfileConfig,
  nowMs: number,
  includeGeneration = false,
) {
  const authorization = authorizationOf(profile, nowMs)
  let unavailableReason: string | null = null
  if (!profile.enabled) unavailableReason = 'MODEL_PROFILE_DISABLED'
  else if (profile.authorizationState !== 'active') unavailableReason = 'MODEL_AUTHORIZATION_REVOKED'
  else if (authorization.expired) unavailableReason = 'MODEL_AUTHORIZATION_EXPIRED'
  return {
    profileKey: profile.profileKey,
    purpose: profile.purpose,
    displayName: profile.displayName,
    provider: config.provider,
    modelId: config.modelId,
    capabilities: config.capabilities,
    chatModes: config.chatModes,
    configVersion: profile.publishedVersion,
    parameters: config.parameters,
    ...(includeGeneration && config.generation ? { generation: config.generation } : {}),
    rateLimit: config.rateLimit,
    available: unavailableReason === null,
    unavailableReason,
    authorization: authorization.view,
  }
}
