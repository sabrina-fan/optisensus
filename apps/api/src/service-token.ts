import { randomUUID, sign } from 'node:crypto'
import type { ServiceJwtConfig } from './identity-config.js'

export type ServiceTokenClaims = {
  iss: string
  aud: string
  clientId: string
  tenantId: string
  ownerNamespace: string
  scope: string
  iat: number
  exp: number
  jti: string
}

function segment(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

export function createServiceToken(
  config: ServiceJwtConfig,
  options: { now?: Date; jti?: string } = {},
): { token: string; claims: ServiceTokenClaims } {
  const now = options.now ?? new Date()
  const iat = Math.floor(now.getTime() / 1000)
  const claims: ServiceTokenClaims = {
    iss: config.issuer,
    aud: config.audience,
    clientId: config.clientId,
    tenantId: config.tenantId,
    ownerNamespace: config.ownerNamespace,
    scope: config.scope,
    iat,
    exp: iat + config.ttlSeconds,
    jti: options.jti ?? randomUUID(),
  }
  const header = segment({ alg: 'EdDSA', typ: 'JWT' })
  const payload = segment(claims)
  const signingInput = `${header}.${payload}`
  const signature = sign(null, Buffer.from(signingInput, 'utf8'), config.privateKey).toString('base64url')
  return { token: `${signingInput}.${signature}`, claims }
}
