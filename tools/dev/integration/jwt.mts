import { createPrivateKey, randomUUID, sign } from 'node:crypto'

export type ServiceTokenInput = {
  privateKeyPem: string
  keyId: string
  clientId: string
  issuer: string
  audience: string
  environment: string
  tenantId: string
  ownerNamespace: string
  scope: string
  actorId?: string
  ttlSeconds?: number
  now?: Date
}

export type ServiceTokenClaims = {
  iss: string
  aud: string
  clientId: string
  environment: string
  tenantId: string
  ownerNamespace: string
  scope: string
  actorId?: string
  iat: number
  exp: number
  jti: string
}

function encodeSegment(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

export function signServiceToken(input: ServiceTokenInput): { token: string; claims: ServiceTokenClaims } {
  const now = input.now ?? new Date()
  const iat = Math.floor(now.getTime() / 1000)
  const ttl = input.ttlSeconds ?? 30
  const claims: ServiceTokenClaims = {
    iss: input.issuer,
    aud: input.audience,
    clientId: input.clientId,
    environment: input.environment,
    tenantId: input.tenantId,
    ownerNamespace: input.ownerNamespace,
    scope: input.scope,
    ...(input.actorId === undefined ? {} : { actorId: input.actorId }),
    iat,
    exp: iat + ttl,
    jti: randomUUID(),
  }
  const header = encodeSegment({ alg: 'EdDSA', typ: 'JWT', kid: input.keyId })
  const payload = encodeSegment(claims)
  const signingInput = `${header}.${payload}`
  const key = createPrivateKey(input.privateKeyPem)
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('服务令牌私钥必须为 Ed25519')
  }
  const signature = sign(null, Buffer.from(signingInput, 'utf8'), key).toString('base64url')
  return { token: `${signingInput}.${signature}`, claims }
}
