import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const REMOTE_PLATFORM_BASE_URL = 'https://airesp.tongchongpet.cn/platform-api'

export type QaFrameRemoteIdentity = {
  readonly privateKeyPem: string
  readonly keyId: string
  readonly issuer: string
  readonly audience: string
  readonly clientId: string
  readonly environment: string
  readonly tenantId: string
  readonly scope: string
}

type IdentityMetadata = Partial<{
  keyId: string
  issuer: string
  audience: string
  clientId: string
  environment: string
  tenantId: string
  ownerNamespace: string
  scope: string
  privateKeyPath: string
}>

function textField(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`服务身份元数据缺少 ${label}`)
  }
  return value.trim()
}

export async function loadQaFrameRemoteIdentity(): Promise<QaFrameRemoteIdentity> {
  const configDir = join(homedir(), '.config', 'tc-platform')
  const metadataPath =
    process.env.QA_FRAME_SERVICE_IDENTITY_METADATA ?? join(configDir, 'optisensus-service-jwt.json')
  const metadataRaw = await readFile(metadataPath, 'utf8')
  const metadata = JSON.parse(metadataRaw) as IdentityMetadata
  const privateKeyPath =
    process.env.QA_FRAME_SERVICE_IDENTITY_PRIVATE_KEY ??
    metadata.privateKeyPath ??
    join(configDir, 'optisensus-service-jwt-private.pem')
  const privateKeyPem = await readFile(privateKeyPath, 'utf8')
  return {
    privateKeyPem,
    keyId: textField(metadata.keyId, 'keyId'),
    issuer: textField(metadata.issuer, 'issuer'),
    audience: textField(metadata.audience, 'audience'),
    clientId: textField(metadata.clientId, 'clientId'),
    environment: metadata.environment ?? 'test',
    tenantId: textField(metadata.tenantId, 'tenantId'),
    scope: textField(metadata.scope, 'scope'),
  }
}

export function qaFrameServiceJwtEnv(identity: QaFrameRemoteIdentity): Record<string, string> {
  return {
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: identity.privateKeyPem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: identity.keyId,
    OPTISENSUS_SERVICE_JWT_ISSUER: identity.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: identity.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: identity.clientId,
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: identity.environment,
    OPTISENSUS_SERVICE_JWT_TENANT_ID: identity.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: 'qa-frame-remote-owner',
    OPTISENSUS_SERVICE_JWT_SCOPE: identity.scope,
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
  }
}
