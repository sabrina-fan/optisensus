import { createHash } from 'node:crypto'
import { addProfileVersion, credentialMap, profileMap, requireProfile } from './mp-005-simulator-state.mts'
import {
  SimHttpError,
  type SimCredential,
  type SimProfile,
  type SimProfileConfig,
  type SimVersion,
  type SimulatorState,
} from './mp-005-simulator-types.mts'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function authorizationView(profile: SimProfile, nowMs: number) {
  const expired =
    profile.authorizationExpiresAt !== null && Date.parse(profile.authorizationExpiresAt) <= nowMs
  return {
    state: profile.authorizationState,
    authorized: profile.authorizationState === 'active' && !expired,
    expiresAt: profile.authorizationExpiresAt,
  }
}

function configView(state: SimulatorState, config: SimProfileConfig) {
  return { ...clone(config), ...state.adminExtra?.draft }
}

export function adminProfileView(state: SimulatorState, profile: SimProfile) {
  return {
    profileKey: profile.profileKey,
    purpose: profile.purpose,
    displayName: profile.displayName,
    draft: configView(state, profile.draft),
    publishedVersion: profile.publishedVersion,
    enabled: profile.enabled,
    authorization: authorizationView(profile, Date.now()),
    draftUpdatedBy: profile.draftUpdatedBy,
    draftUpdatedAt: profile.draftUpdatedAt,
    createdBy: profile.createdBy,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    ...state.adminExtra?.profile,
  }
}

export function adminVersionView(state: SimulatorState, version: SimVersion) {
  return {
    version: version.version,
    action: version.action,
    sourceVersion: version.sourceVersion,
    purpose: version.purpose,
    displayName: version.displayName,
    config: configView(state, version.config),
    changeSummary: version.changeSummary,
    actorId: version.actorId,
    createdAt: version.createdAt,
  }
}

export function adminCredentialView(state: SimulatorState, credential: SimCredential) {
  return {
    alias: credential.alias,
    provider: credential.provider,
    mode: credential.mode,
    status: credential.status,
    keyId: credential.keyId,
    fingerprint: credential.fingerprint,
    createdBy: credential.createdBy,
    updatedBy: credential.updatedBy,
    createdAt: credential.createdAt,
    updatedAt: credential.updatedAt,
    ...state.adminExtra?.credential,
  }
}

export function listAdminProfiles(state: SimulatorState, ownerNamespace: string, purpose?: string) {
  const profiles = profileMap(state, ownerNamespace)
  return [...profiles.values()]
    .filter((profile) => purpose === undefined || profile.purpose === purpose)
    .sort((left, right) => left.profileKey.localeCompare(right.profileKey))
    .map((profile) => adminProfileView(state, profile))
}

export function createAdminProfile(
  state: SimulatorState,
  ownerNamespace: string,
  input: {
    profileKey: string
    purpose: string
    displayName: string
    config: SimProfileConfig
    actorId: string
    now: string
  },
): SimProfile {
  const profiles = profileMap(state, ownerNamespace)
  if (profiles.has(input.profileKey)) throw new SimHttpError(409, 'MODEL_PROFILE_EXISTS')
  const profile: SimProfile = {
    profileKey: input.profileKey,
    purpose: input.purpose,
    displayName: input.displayName,
    draft: clone(input.config),
    enabled: true,
    authorizationState: 'active',
    authorizationExpiresAt: null,
    publishedVersion: null,
    versions: [],
    rateCount: 0,
    draftUpdatedBy: input.actorId,
    draftUpdatedAt: input.now,
    createdBy: input.actorId,
    createdAt: input.now,
    updatedAt: input.now,
  }
  profiles.set(profile.profileKey, profile)
  return profile
}

export type AdminMutationMeta = { actorId: string; now: string }

export type AdminVersionMutation = AdminMutationMeta & { changeSummary: string | null }

export function updateAdminDraft(
  state: SimulatorState,
  ownerNamespace: string,
  profileKey: string,
  config: SimProfileConfig,
  meta: AdminMutationMeta,
): SimProfile {
  const profile = requireProfile(state, ownerNamespace, profileKey)
  profile.draft = clone(config)
  profile.draftUpdatedBy = meta.actorId
  profile.draftUpdatedAt = meta.now
  profile.updatedAt = meta.now
  return profile
}

export function publishAdminProfile(
  state: SimulatorState,
  ownerNamespace: string,
  profileKey: string,
  input: AdminVersionMutation,
) {
  const profile = requireProfile(state, ownerNamespace, profileKey)
  const version = addProfileVersion(profile, profile.draft, {
    action: 'publish',
    sourceVersion: null,
    changeSummary: input.changeSummary,
    actorId: input.actorId,
    now: input.now,
  })
  return { profile: adminProfileView(state, profile), version: adminVersionView(state, version) }
}

export function rollbackAdminProfile(
  state: SimulatorState,
  ownerNamespace: string,
  profileKey: string,
  targetVersion: number,
  input: AdminVersionMutation,
) {
  const profile = requireProfile(state, ownerNamespace, profileKey)
  const target = profile.versions.find((item) => item.version === targetVersion)
  if (!target) throw new SimHttpError(404, 'MODEL_VERSION_NOT_FOUND')
  const version = addProfileVersion(profile, target.config, {
    action: 'rollback',
    sourceVersion: targetVersion,
    changeSummary: input.changeSummary,
    actorId: input.actorId,
    now: input.now,
  })
  return { profile: adminProfileView(state, profile), version: adminVersionView(state, version) }
}

export function listAdminVersions(state: SimulatorState, ownerNamespace: string, profileKey: string) {
  const profile = requireProfile(state, ownerNamespace, profileKey)
  return [...profile.versions]
    .sort((left, right) => right.version - left.version)
    .map((version) => adminVersionView(state, version))
}

export function listAdminCredentials(state: SimulatorState, ownerNamespace: string) {
  const credentials = credentialMap(state, ownerNamespace)
  return [...credentials.values()]
    .sort((left, right) => left.alias.localeCompare(right.alias))
    .map((credential) => adminCredentialView(state, credential))
}

function fingerprintOf(material: string): string {
  return createHash('sha256').update(material, 'utf8').digest('hex').slice(0, 16)
}

export function createAdminCredential(
  state: SimulatorState,
  ownerNamespace: string,
  input: {
    alias: string
    provider: string
    mode: 'mock' | 'encrypted'
    secret?: string
    actorId: string
    now: string
  },
): SimCredential {
  const credentials = credentialMap(state, ownerNamespace)
  if (credentials.has(input.alias)) throw new SimHttpError(409, 'MODEL_CREDENTIAL_EXISTS')
  const secret = input.mode === 'mock' ? '' : (input.secret ?? '')
  const credential: SimCredential = {
    alias: input.alias,
    provider: input.provider,
    mode: input.mode,
    secret,
    status: 'active',
    keyId: input.mode === 'mock' ? null : 'synthetic-key-1',
    fingerprint: fingerprintOf(`${input.alias}:${input.provider}:${input.mode}:${secret}`),
    createdBy: input.actorId,
    updatedBy: input.actorId,
    createdAt: input.now,
    updatedAt: input.now,
  }
  credentials.set(credential.alias, credential)
  return credential
}

export function rotateAdminCredential(
  state: SimulatorState,
  ownerNamespace: string,
  alias: string,
  input: {
    mode: 'mock' | 'encrypted'
    secret?: string
    actorId: string
    now: string
  },
): SimCredential {
  const credential = credentialMap(state, ownerNamespace).get(alias)
  if (!credential) throw new SimHttpError(404, 'MODEL_CREDENTIAL_NOT_FOUND')
  const secret = input.mode === 'mock' ? '' : (input.secret ?? '')
  credential.mode = input.mode
  credential.secret = secret
  credential.status = 'active'
  credential.keyId = input.mode === 'mock' ? null : 'synthetic-key-2'
  credential.fingerprint = fingerprintOf(
    `${alias}:${credential.provider}:${input.mode}:${secret}:${input.now}`,
  )
  credential.updatedBy = input.actorId
  credential.updatedAt = input.now
  return credential
}

export function revokeAdminCredential(
  state: SimulatorState,
  ownerNamespace: string,
  alias: string,
  meta: AdminMutationMeta,
): SimCredential {
  const credential = credentialMap(state, ownerNamespace).get(alias)
  if (!credential) throw new SimHttpError(404, 'MODEL_CREDENTIAL_NOT_FOUND')
  credential.status = 'revoked'
  credential.updatedBy = meta.actorId
  credential.updatedAt = meta.now
  return credential
}
