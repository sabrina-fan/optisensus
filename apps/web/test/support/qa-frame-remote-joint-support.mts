import { createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { createServiceToken } from '../../../api/src/service-token.ts'
import type { ServiceJwtConfig } from '../../../api/src/identity-config.ts'
import {
  issueReadGrant,
  issueWriteGrant,
  readVersionBytes,
  recordOf,
  sha256,
  type Json,
  type Remote,
} from './qa-frame-remote-api.mts'
import { REMOTE_PLATFORM_BASE_URL } from './qa-frame-remote-identity.mts'
import { createQaFrameRemotePlatform } from './qa-frame-remote-platform.mts'

export type Check = { readonly name: string; readonly ok: boolean; readonly detail?: unknown }

export const checks: Check[] = []

export function check(name: string, ok: boolean, detail?: unknown): void {
  checks.push({ name, ok, ...(detail === undefined ? {} : { detail }) })
}

function configOf(remote: Remote, overrides: Partial<ServiceJwtConfig> = {}): ServiceJwtConfig {
  return {
    privateKey: createPrivateKey(remote.identity.privateKeyPem),
    keyId: remote.identity.keyId,
    issuer: remote.identity.issuer,
    audience: remote.identity.audience,
    clientId: remote.identity.clientId,
    environment: remote.identity.environment,
    tenantId: remote.identity.tenantId,
    ownerNamespace: remote.caller.ownerNamespace,
    scope: remote.identity.scope,
    ttlSeconds: 30,
    ...overrides,
  }
}

function tokenOf(
  remote: Remote,
  configOverrides: Partial<ServiceJwtConfig> = {},
  options: { now?: Date; scope?: string } = {},
): string {
  return createServiceToken(configOf(remote, configOverrides), {
    ownerNamespace: remote.caller.ownerNamespace,
    actorId: remote.caller.actorId,
    scope: options.scope ?? 'platform.probe media.execute',
    ...(options.now === undefined ? {} : { now: options.now }),
  }).token
}

async function missingStatus(headers: Record<string, string>, token?: string): Promise<number> {
  const response = await fetch(`${REMOTE_PLATFORM_BASE_URL}/v2/executions/run_missing`, {
    headers: { ...headers, ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }) },
    redirect: 'error',
  })
  return response.status
}

function traceHeadersOf(remote: Remote): Record<string, string> {
  return {
    'X-Tenant-Id': remote.identity.tenantId,
    'X-Namespace': remote.caller.ownerNamespace,
    'X-Actor-Id': remote.caller.actorId,
    'X-Trace-Id': 'qa-joint-auth',
  }
}

async function tokenChecks(remote: Remote, headers: Record<string, string>): Promise<void> {
  const { privateKey: wrongKey } = generateKeyPairSync('ed25519')
  const cases: {
    name: string
    config?: Partial<ServiceJwtConfig>
    options?: { now?: Date; scope?: string }
    expect: (status: number) => boolean
  }[] = [
    {
      name: 'mp001.expired-token-401',
      config: { ttlSeconds: 20 },
      options: { now: new Date(Date.now() - 120_000) },
      expect: (status) => status === 401,
    },
    { name: 'mp001.wrong-key-401', config: { privateKey: wrongKey }, expect: (status) => status === 401 },
    {
      name: 'mp001.wrong-audience-401',
      config: { audience: 'wrong-audience' },
      expect: (status) => status === 401,
    },
    {
      name: 'mp001.missing-required-scope',
      options: { scope: 'media.execute' },
      expect: (status) => status === 401 || status === 403,
    },
  ]
  for (const entry of cases) {
    const status = await missingStatus(headers, tokenOf(remote, entry.config, entry.options))
    check(entry.name, entry.expect(status), { status })
  }
}

async function namespaceChecks(remote: Remote, versionId: string): Promise<Json> {
  const otherNs = `ns_qa_frame_joint_other_${Date.now()}`
  const other = createQaFrameRemotePlatform({
    baseUrl: REMOTE_PLATFORM_BASE_URL,
    identity: remote.identity,
    ownerNamespace: otherNs,
    actorId: 'qa-joint-other',
  })
  const crossAsset = await other.getVersion(versionId)
  check('mp001.cross-namespace-asset-denied', crossAsset.status === 403 || crossAsset.status === 404, {
    status: crossAsset.status,
    code: recordOf(crossAsset.body).code ?? null,
  })
  const headerMismatch = await remote.request('GET', '/v2/executions/run_missing', {
    headers: { 'X-Namespace': otherNs },
  })
  check('mp001.header-identity-mismatch-denied', headerMismatch.status === 403, {
    status: headerMismatch.status,
    code: recordOf(headerMismatch.body).code ?? null,
  })
  return { otherNamespace: otherNs }
}

export async function identityChecks(remote: Remote, versionId: string): Promise<Json> {
  const headers = traceHeadersOf(remote)
  const anonymous = await missingStatus(headers)
  check('mp001.anonymous-401', anonymous === 401, { status: anonymous })
  const invalid = await missingStatus(headers, 'not-a-jwt')
  check('mp001.invalid-token-401', invalid === 401, { status: invalid })
  await tokenChecks(remote, headers)
  return namespaceChecks(remote, versionId)
}

export async function storageReadChecks(
  remote: Remote,
  sampleBytes: Buffer,
  sourceVersion: Json,
): Promise<Json> {
  const versionId = String(sourceVersion.versionId)
  const get = await remote.getVersion(versionId)
  const getVersion = recordOf(get.body.version)
  check(
    'mp002.get-version',
    get.status === 200 &&
      getVersion.sha256 === sha256(sampleBytes) &&
      getVersion.byteSize === sampleBytes.length,
    {
      status: get.status,
      sha256: getVersion.sha256 ?? null,
      byteSize: getVersion.byteSize ?? null,
    },
  )
  const read = await issueReadGrant(remote, versionId)
  check('mp002.read-grant-issued', read.status === 201 && typeof read.grant.url === 'string', {
    status: read.status,
  })
  const url = String(read.grant.url)
  const full = await readVersionBytes(url)
  check('mp002.read-full', full.status === 200 && sha256(full.bytes) === sha256(sampleBytes), {
    status: full.status,
    byteSize: full.bytes.length,
  })
  const range = await readVersionBytes(url, 'bytes=0-99')
  check(
    'mp002.range-206',
    range.status === 206 &&
      range.bytes.length === 100 &&
      range.headers.get('content-range') === `bytes 0-99/${sampleBytes.length}`,
    {
      status: range.status,
      contentRange: range.headers.get('content-range'),
    },
  )
  const badRange = await readVersionBytes(url, 'bytes=99999999-')
  check('mp002.range-416', badRange.status === 416, { status: badRange.status })
  const tamperedUrl = url.replace(/sig=([^&]+)/u, 'sig=invalid-signature')
  const tampered = await readVersionBytes(tamperedUrl)
  check('mp002.tampered-grant-denied', tampered.status === 403 || tampered.status === 401, {
    status: tampered.status,
    body: recordOf(tampered.bytes.toString('utf8').slice(0, 200)),
  })
  return { readGrant: read.grant }
}

async function writeGrantChecks(remote: Remote): Promise<void> {
  const writer = await issueWriteGrant(remote, {
    contentType: 'image/jpeg',
    maxBytes: 64,
    retentionClass: 'temp',
  })
  const wg = writer.grant
  const sigTampered = String(wg.url).replace(/sig=([^&]+)/u, 'sig=invalid-signature')
  const badSig = await fetch(sigTampered, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: Buffer.alloc(10),
    redirect: 'error',
  })
  check('mp002.write-tampered-denied', badSig.status === 403 || badSig.status === 401, {
    status: badSig.status,
  })
  const wrongType = await fetch(String(wg.url), {
    method: 'PUT',
    headers: { 'Content-Type': 'text/plain' },
    body: Buffer.alloc(10),
    redirect: 'error',
  })
  check('mp002.write-content-type-415', wrongType.status === 415, { status: wrongType.status })
  const oversize = await fetch(String(wg.url), {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: Buffer.alloc(65),
    redirect: 'error',
  })
  check('mp002.write-oversize-413', oversize.status === 413, { status: oversize.status })
  const goodPut = await fetch(String(wg.url), {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: Buffer.alloc(10),
    redirect: 'error',
  })
  check('mp002.write-put', goodPut.status === 200 || goodPut.status === 201, { status: goodPut.status })
  const wrongDigest = await remote.request(
    'POST',
    `/v1/storage/write-grants/${encodeURIComponent(writer.writeId)}/complete`,
    { body: { sha256: '0'.repeat(64), fileName: 'bad.jpg' } },
  )
  check(
    'mp002.complete-wrong-digest-422',
    wrongDigest.status === 422 && recordOf(wrongDigest.body).code === 'ASSET_DIGEST_MISMATCH',
    {
      status: wrongDigest.status,
      code: recordOf(wrongDigest.body).code ?? null,
    },
  )
}

async function holdAndCleanupChecks(remote: Remote, versionId: string): Promise<void> {
  const hold = await remote.request('POST', `/v1/storage/assets/${encodeURIComponent(versionId)}/holds`, {
    body: { holderId: 'qa-joint-hold-1' },
  })
  check('mp002.hold-acquire', hold.status === 200 || hold.status === 201, {
    status: hold.status,
    body: recordOf(hold.body),
  })
  const otherNs = `ns_qa_frame_joint_other_${Date.now()}`
  const other = createQaFrameRemotePlatform({
    baseUrl: REMOTE_PLATFORM_BASE_URL,
    identity: remote.identity,
    ownerNamespace: otherNs,
    actorId: 'qa-joint-other',
  })
  const crossHold = await other.request('POST', `/v1/storage/assets/${encodeURIComponent(versionId)}/holds`, {
    body: { holderId: 'qa-joint-other-hold' },
  })
  check('mp002.cross-namespace-hold-denied', crossHold.status === 403, { status: crossHold.status })
  const release = await remote.request(
    'DELETE',
    `/v1/storage/assets/${encodeURIComponent(versionId)}/holds/qa-joint-hold-1`,
  )
  check('mp002.hold-release', release.status === 200 || release.status === 204, { status: release.status })
  const cleanupNoAdmin = await remote.request('POST', '/v1/storage/cleanup/run', { body: { phase: 'mark' } })
  check('mp002.cleanup-requires-admin', cleanupNoAdmin.status === 403, { status: cleanupNoAdmin.status })
  const cleanupAdmin = await remote.request('POST', '/v1/storage/cleanup/run', {
    body: { phase: 'mark' },
    scope: 'storage.admin',
  })
  check('mp002.cleanup-admin-scope', cleanupAdmin.status === 200, {
    status: cleanupAdmin.status,
    body: recordOf(cleanupAdmin.body),
  })
}

export type StorageCheckResult = {
  readonly report: Json
  readonly expiringUrl: string | undefined
  readonly expiringExpiresAt: string | undefined
}

export async function storageChecks(
  remote: Remote,
  sampleBytes: Buffer,
  sourceVersion: Json,
): Promise<StorageCheckResult> {
  const versionId = String(sourceVersion.versionId)
  await storageReadChecks(remote, sampleBytes, sourceVersion)
  await writeGrantChecks(remote)
  await holdAndCleanupChecks(remote, versionId)
  const expiring = await issueReadGrant(remote, versionId)
  const grant = expiring.grant
  const grantId = typeof grant.grantId === 'string' ? grant.grantId : null
  const expiresAt = typeof grant.expiresAt === 'string' ? grant.expiresAt : null
  const purpose = typeof grant.purpose === 'string' ? grant.purpose : null
  const url = typeof grant.url === 'string' ? grant.url : undefined
  return {
    report: {
      expiringReadGrant: { grantId, expiresAt, versionId, purpose, urlRedacted: url !== undefined },
    },
    expiringUrl: url,
    expiringExpiresAt: expiresAt ?? undefined,
  }
}
