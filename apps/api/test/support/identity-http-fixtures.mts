import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import type { ApiClient } from './identity-http-client.mts'
import type { PlatformIdentity, ProbeObservation } from './identity-platform-stub.mts'

export const identityConfig: PlatformIdentity = {
  keyId: 'optisensus-http-2026',
  issuer: 'issuer-synthetic',
  audience: 'audience-synthetic',
  clientId: 'client-synthetic',
  tenantId: 'tenant-synthetic',
  ownerNamespace: 'synthetic-owner-http-ic',
  scope: 'platform.probe',
}

export const sessionSecret = randomBytes(24).toString('hex')
export const adminToken = randomBytes(18).toString('hex')
export const initialPassword = 'initial-Synthetic-2026!'
export const nextPassword = 'changed-Synthetic-2026!'
export const resetEmail = 'test-cy-owner@example.test'
export const resetInitial = 'reset-initial-Synthetic-2026!'
export const resetNext = 'reset-next-Synthetic-2026!'

const keyPair = generateKeyPairSync('ed25519')
export const privatePem = keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
export const publicKey = keyPair.publicKey

const platformAdminKeyPair = generateKeyPairSync('ed25519')
export const platformAdminPrivatePem = platformAdminKeyPair.privateKey
  .export({ type: 'pkcs8', format: 'pem' })
  .toString()
export const platformAdminPublicKey = platformAdminKeyPair.publicKey
export const platformAdminIdentityConfig = {
  keyId: 'optisensus-platform-admin-http-2026',
  clientId: 'client-platform-admin-synthetic',
  scope: 'model.admin',
} as const

export type FlowContext = {
  client: ApiClient
  authUrl: string
  identityUrl: string
  identity: PlatformIdentity
  probes: ProbeObservation[]
  output: () => string
  adminToken: string
  sessionSecret: string
  privatePem: string
}

export function syntheticDatabaseName(): string {
  return `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`
}
