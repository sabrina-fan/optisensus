import type { RuntimeManifest, RuntimeSecrets } from './runtime-files.mts'
import { signServiceToken, type ServiceTokenClaims } from './jwt.mts'

export const FULL_SERVICE_SCOPE = 'platform.probe media.execute media.worker storage.read storage.write'

type ActorName = 'primary' | 'second'

export type ActorTokenInput = {
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
  actor: ActorName
  ownerNamespace: string
  actorId: string
  scope?: string
  now?: Date
  ttlSeconds?: number
}

export function signActorToken(input: ActorTokenInput): { token: string; claims: ServiceTokenClaims } {
  const grant = input.actor === 'second' ? input.manifest.identity.second : input.manifest.identity.primary
  const privateKeyPem =
    input.actor === 'second'
      ? input.runtimeSecrets.secondPrivateKeyPem
      : input.runtimeSecrets.primaryPrivateKeyPem
  return signServiceToken({
    privateKeyPem,
    keyId: grant.keyId,
    clientId: grant.clientId,
    issuer: input.manifest.identity.issuer,
    audience: input.manifest.identity.audience,
    environment: input.manifest.identity.environment,
    tenantId: input.manifest.identity.tenantId,
    ownerNamespace: input.ownerNamespace,
    scope: input.scope ?? FULL_SERVICE_SCOPE,
    actorId: input.actorId,
    ...(input.ttlSeconds === undefined ? {} : { ttlSeconds: input.ttlSeconds }),
    ...(input.now === undefined ? {} : { now: input.now }),
  })
}

export function secondNamespaceOf(runId: string): string {
  return `ns_${runId}_second`
}

export function primaryNamespaceOf(runId: string, suffix = 'primary'): string {
  return `ns_${runId}_${suffix}`
}
