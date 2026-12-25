import { generateKeyPairSync } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../../../../', import.meta.url))
export const apiEntry = resolve(root, 'apps/api/dist/main.js')
export const webDir = resolve(root, 'apps/web')
export const webEntry = resolve(webDir, 'scripts/start.mts')
export const screenshotDir = process.env.BASE003_SCREENSHOT_DIR
  ? resolve(root, process.env.BASE003_SCREENSHOT_DIR)
  : resolve(root, '.cache/base-003')

export const email = 'test-ic-owner@example.test'
export const initialPassword = 'initial-Base003-2026!'
export const changedPassword = 'changed-Base003-2026!'
export const expiredAttemptPassword = 'expired-Base003-2026!'
export const resetPassword = 'reset-Base003-2026!'

export type PlatformIdentity = {
  keyId: string
  issuer: string
  audience: string
  clientId: string
  environment?: string
  tenantId: string
  ownerNamespace: string
  scope: string
}

export const identity: PlatformIdentity = {
  keyId: 'optisensus-web-2026',
  issuer: 'optisensus-api',
  audience: 'tc-agent-runtime',
  clientId: 'optisensus-business-api',
  environment: 'test',
  tenantId: 'synthetic-tenant',
  ownerNamespace: 'synthetic-owner-web-ic',
  scope: 'platform.probe',
}

export const keyPair = generateKeyPairSync('ed25519')
export const otherKeyPair = generateKeyPairSync('ed25519')
export const platformAdminKeyPair = generateKeyPairSync('ed25519')
export const platformAdminPrivatePem = platformAdminKeyPair.privateKey
  .export({ type: 'pkcs8', format: 'pem' })
  .toString()
export const platformAdminIdentity = {
  keyId: 'optisensus-platform-admin-web-2026',
  clientId: 'optisensus-platform-admin',
  scope: 'model.admin',
} as const
export const privatePem = keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
export const publicPem = keyPair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
export const sessionSecret = 'synthetic-session-secret-base003-2026'
export const adminToken = 'synthetic-admin-token-base003-2026'

export type ResetRequestView = {
  id: string
  email: string
  status: string
  expiresAt: string | null
}

export type ProbeObservation = {
  claims: Record<string, unknown>
  traceId: string | undefined
}
