import { IntegrationError } from './safety.mts'
import { createPublicKey, generateKeyPairSync } from 'node:crypto'
import { scopeIdsOf } from './identities.mts'
import { primaryNamespaceOf, secondNamespaceOf } from './identity-token.mts'
import { signServiceToken } from './jwt.mts'
import type { RuntimeManifest } from './runtime-files.mts'

export type WorkerRole = 'primary' | 'second' | 'browser'
export type WorkerKeys = Record<WorkerRole, string>

export function generateWorkerKeys(): WorkerKeys {
  const generate = () =>
    generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()
  return { primary: generate(), second: generate(), browser: generate() }
}

function workerIdentity(runId: string, role: WorkerRole) {
  const namespaces = {
    primary: primaryNamespaceOf(runId),
    second: secondNamespaceOf(runId),
    browser: scopeIdsOf(runId, 'multi', 'ic').ownerNamespace,
  }
  return {
    clientId: `qa-worker-${role}`,
    keyId: `qa-worker-${runId}-${role}`,
    ownerNamespace: namespaces[role],
  }
}

export function workerGrants(runId: string, manifest: RuntimeManifest, keys: WorkerKeys) {
  const { environment, tenantId } = manifest.identity
  return (['primary', 'second', 'browser'] as const).map((role) => ({
    ...workerIdentity(runId, role),
    environment,
    tenantId,
    identityType: 'media-worker',
    requiredScopes: ['media.worker'],
    allowedScopes: ['media.worker'],
    publicKey: createPublicKey(keys[role]).export({ format: 'pem', type: 'spki' }).toString(),
  }))
}

export function signWorkerToken(
  input: { runId: string; manifest: RuntimeManifest },
  role: WorkerRole,
  privateKeyPem: string,
  actorId: string,
  namespace: string,
) {
  const { issuer, audience, environment, tenantId } = input.manifest.identity
  const identity = workerIdentity(input.runId, role)
  if (identity.ownerNamespace !== namespace)
    throw new IntegrationError('SCOPE_MISMATCH', '执行身份与命名空间不匹配')
  return signServiceToken({
    ...identity,
    issuer,
    audience,
    environment,
    tenantId,
    privateKeyPem,
    actorId,
    scope: 'media.worker',
  }).token
}
