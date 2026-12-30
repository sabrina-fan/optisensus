import { randomUUID, sign } from 'node:crypto'
import type { ServiceJwtConfig } from './identity-config.js'

export type ServiceTokenClaims = {
  iss: string
  aud: string
  clientId: string
  environment?: string
  tenantId: string
  ownerNamespace: string
  scope: string
  mp005Version?: '0.9.0'
  actorId?: string
  iat: number
  exp: number
  jti: string
}

function segment(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

export function createServiceToken(
  config: ServiceJwtConfig,
  options: {
    now?: Date
    jti?: string
    ownerNamespace?: string
    mp005Version?: '0.9.0'
    actorId?: string
    scope?: string
  } = {},
): { token: string; claims: ServiceTokenClaims } {
  const now = options.now ?? new Date()
  const iat = Math.floor(now.getTime() / 1000)
  const claims: ServiceTokenClaims = {
    iss: config.issuer,
    aud: config.audience,
    clientId: config.clientId,
    ...(config.environment === undefined ? {} : { environment: config.environment }),
    tenantId: config.tenantId,
    ownerNamespace: options.ownerNamespace ?? config.ownerNamespace,
    scope: options.scope ?? config.scope,
    ...(options.actorId === undefined ? {} : { actorId: options.actorId }),
    ...(options.mp005Version && { mp005Version: options.mp005Version }),
    iat,
    exp: iat + config.ttlSeconds,
    jti: options.jti ?? randomUUID(),
  }
  const header = segment({ alg: 'EdDSA', typ: 'JWT', kid: config.keyId })
  const payload = segment(claims)
  const signingInput = `${header}.${payload}`
  const signature = sign(null, Buffer.from(signingInput, 'utf8'), config.privateKey).toString('base64url')
  return { token: `${signingInput}.${signature}`, claims }
}
