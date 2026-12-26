import { FULL_SERVICE_SCOPE } from '../integration/identity-token.mts'
import type { RecoveryEnvironment } from './context.mts'
import { signActor, type PlatformAuth, type StorageTokenInput, type TokenOverride } from './platform.mts'

export type ProviderCaller = {
  readonly ownerNamespace: string
  readonly actorId: string
}

export type KeyChoice = 'old' | 'rotated'

export type ProviderTokenOptions = {
  readonly key?: KeyChoice
  readonly actorId?: string
  readonly scope?: string
  readonly ttlSeconds?: number
  readonly now?: Date
}

export function platformBaseUrlOf(env: RecoveryEnvironment): string {
  return `http://127.0.0.1:${env.servicePorts.platformApi}`
}

function authOf(env: RecoveryEnvironment): PlatformAuth {
  return { manifest: env.manifest, runtimeSecrets: env.runtimeSecrets }
}

function oldKeyOverride(env: RecoveryEnvironment): TokenOverride {
  return {
    keyId: env.manifest.identity.primary.keyId,
    clientId: env.manifest.identity.primary.clientId,
    privateKeyPem: env.runtimeSecrets.primaryPrivateKeyPem,
  }
}

function rotatedKeyOverride(env: RecoveryEnvironment): TokenOverride {
  return {
    keyId: env.rotatedKey.keyId,
    clientId: env.rotatedKey.clientId,
    privateKeyPem: env.rotatedKey.privateKeyPem,
  }
}

function tokenOverrideOf(
  env: RecoveryEnvironment,
  key: KeyChoice,
  extras: {
    readonly actorId?: string
    readonly scope?: string
    readonly ttlSeconds?: number
    readonly now?: Date
  } = {},
): TokenOverride {
  return {
    ...(key === 'rotated' ? rotatedKeyOverride(env) : oldKeyOverride(env)),
    ...(extras.actorId === undefined ? {} : { actorId: extras.actorId }),
    ...(extras.scope === undefined ? {} : { scope: extras.scope }),
    ...(extras.ttlSeconds === undefined ? {} : { ttlSeconds: extras.ttlSeconds }),
    ...(extras.now === undefined ? {} : { now: extras.now }),
  }
}

function defaultProviderKey(env: RecoveryEnvironment): KeyChoice {
  return env.platformAuthMode === 'rotated-only' ? 'rotated' : 'old'
}

export function providerToken(
  env: RecoveryEnvironment,
  caller: ProviderCaller,
  options: ProviderTokenOptions = {},
): string {
  const key = options.key ?? defaultProviderKey(env)
  const override = tokenOverrideOf(env, key, {
    actorId: options.actorId ?? caller.actorId,
    ...(options.scope === undefined ? {} : { scope: options.scope }),
    ...(options.ttlSeconds === undefined ? {} : { ttlSeconds: options.ttlSeconds }),
    ...(options.now === undefined ? {} : { now: options.now }),
  })
  return signActor({
    auth: authOf(env),
    ownerNamespace: caller.ownerNamespace,
    actorId: caller.actorId,
    scope: options.scope ?? FULL_SERVICE_SCOPE,
    override,
  })
}

export function workerToken(env: RecoveryEnvironment, caller: ProviderCaller): string {
  return signActor({
    auth: authOf(env),
    ownerNamespace: caller.ownerNamespace,
    actorId: caller.actorId,
    scope: 'media.worker',
    override: env.workerKey,
  })
}

export function storageTokenInput(
  env: RecoveryEnvironment,
  caller: ProviderCaller,
  options: ProviderTokenOptions = {},
): StorageTokenInput {
  return {
    baseUrl: platformBaseUrlOf(env),
    nextToken: () => providerToken(env, caller, options),
  }
}

export function storageAdminTokenInput(env: RecoveryEnvironment, caller: ProviderCaller): StorageTokenInput {
  return {
    baseUrl: platformBaseUrlOf(env),
    nextToken: () =>
      signActor({
        auth: authOf(env),
        ownerNamespace: caller.ownerNamespace,
        actorId: caller.actorId,
        scope: 'storage.admin',
        override: env.cleanupKey,
      }),
  }
}
