import type { RuntimeManifest, RuntimeSecrets } from './runtime-files.mts'
import { signServiceToken, type ServiceTokenClaims, type ServiceTokenInput } from './jwt.mts'

export const FULL_SERVICE_SCOPE = 'platform.probe media.execute media.worker storage.read storage.write'

type ActorName = 'primary' | 'second'

export type ActorTokenInput = {
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
  actor: ActorName
  ownerNamespace: string
  actorId?: string
  scope?: string
  now?: Date
  ttlSeconds?: number
  clientId?: string
  tenantId?: string
  environment?: string
  issuer?: string
  audience?: string
  signingKeyPem?: string
  keyId?: string
}

function privateKeyOf(input: ActorTokenInput): string {
  if (input.signingKeyPem !== undefined) return input.signingKeyPem
  return input.actor === 'second'
    ? input.runtimeSecrets.secondPrivateKeyPem
    : input.runtimeSecrets.primaryPrivateKeyPem
}

function withOptionalFields(base: ServiceTokenInput, input: ActorTokenInput): ServiceTokenInput {
  const result: ServiceTokenInput = { ...base }
  if (input.actorId !== undefined) result.actorId = input.actorId
  if (input.ttlSeconds !== undefined) result.ttlSeconds = input.ttlSeconds
  if (input.now !== undefined) result.now = input.now
  return result
}

export function signActorToken(input: ActorTokenInput): {
  token: string
  claims: ServiceTokenClaims
} {
  const grant = input.actor === 'second' ? input.manifest.identity.second : input.manifest.identity.primary
  const base: ServiceTokenInput = {
    privateKeyPem: privateKeyOf(input),
    keyId: input.keyId ?? grant.keyId,
    clientId: input.clientId ?? grant.clientId,
    issuer: input.issuer ?? input.manifest.identity.issuer,
    audience: input.audience ?? input.manifest.identity.audience,
    environment: input.environment ?? input.manifest.identity.environment,
    tenantId: input.tenantId ?? input.manifest.identity.tenantId,
    ownerNamespace: input.ownerNamespace,
    scope: input.scope ?? FULL_SERVICE_SCOPE,
  }
  return signServiceToken(withOptionalFields(base, input))
}

export function secondNamespaceOf(runId: string): string {
  return `ns_${runId}_second`
}

export function primaryNamespaceOf(runId: string, suffix = 'primary'): string {
  return `ns_${runId}_${suffix}`
}
