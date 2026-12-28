import { createHash, createPublicKey, verify } from 'node:crypto'
import { expect, test } from 'vitest'
import { tempDir, testBatchSecrets, testRuntimeFixture } from './integration-test-helpers.mts'
import { batchDatabaseName, batchLabelOf } from './fixtures.mts'
import { buildFixturePlan } from './fixture-rows.mts'
import {
  FULL_SERVICE_SCOPE,
  primaryNamespaceOf,
  secondNamespaceOf,
  signActorToken,
} from './identity-token.mts'
import { signServiceToken } from './jwt.mts'
import { parseDoctorOutput } from './preflight.mts'
import { sha256Hex, syntheticPng } from './storage-verify.mts'
import {
  IntegrationError,
  assertLoopbackHttpUrl,
  assertLoopbackUrl,
  assertNoSecrets,
  assertPathInside,
  readEvidenceForRun,
  redactSecrets,
  resolveWorkspace,
  secretValuesOf,
  validateRunId,
  validateTarget,
} from './safety.mts'

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn()
    return undefined
  } catch (error) {
    return error instanceof IntegrationError ? error.code : 'UNKNOWN'
  }
}

function expectPlanShape(plan: ReturnType<typeof buildFixturePlan>): void {
  const counts = Object.fromEntries(Object.entries(plan.rows).map(([key, value]) => [key, value.length]))
  expect(counts).toEqual({
    workspaces: 4,
    memberships: 4,
    workbenchEntitlements: 6,
    projects: 6,
    assets: 6,
    assetVersionLinks: 12,
    assetReferences: 6,
    budgetAccounts: 12,
    pricingRules: 6,
    pricingRuleTerms: 12,
  })
  expect(plan.scopes).toHaveLength(6)
  expect(plan.scopes.filter((scope) => scope.identityKey === 'multi')).toHaveLength(3)
  for (const scope of plan.scopes) {
    expect(scope.assetName).toBe('合成样片·同名异版')
    expect(scope.versions.map((item) => item.versionNumber)).toEqual([1, 2])
    expect(new Set(scope.versions.map((item) => item.sha256)).size).toBe(2)
    expect(scope.budgetAccountIds.map((item) => item.unit)).toEqual(['provider_fee_micros', 'compute_ms'])
  }
  expect(new Set(plan.scopes.map((scope) => scope.ownerNamespace)).size).toBe(6)
  expect(new Set(plan.scopes.flatMap((scope) => scope.versions.map((item) => item.versionId))).size).toBe(12)
  expect(new Set(plan.scopes.map((scope) => scope.workspaceId)).size).toBe(4)
}

function expectValidToken(token: string, publicKeyPem: string): void {
  const parts = token.split('.')
  expect(parts).toHaveLength(3)
  const [headerPart = '', payloadPart = '', signaturePart = ''] = parts
  const header: unknown = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'))
  expect(header).toMatchObject({ alg: 'EdDSA', typ: 'JWT' })
  const valid = verify(
    null,
    Buffer.from(`${headerPart}.${payloadPart}`, 'utf8'),
    createPublicKey(publicKeyPem),
    Buffer.from(signaturePart, 'base64url'),
  )
  expect(valid).toBe(true)
}

test('安全校验拒绝生产目标、缺失标识与非本机地址', () => {
  expect(validateTarget(undefined)).toBe('local-synthetic')
  for (const target of ['production', 'prod', 'staging', 'remote', ' ']) {
    expect(codeOf(() => validateTarget(target))).toBe('PRODUCTION_TARGET_REJECTED')
  }
  expect(codeOf(() => validateRunId(undefined))).toBe('RUN_ID_REQUIRED')
  expect(codeOf(() => validateRunId(''))).toBe('RUN_ID_REQUIRED')
  for (const runId of ['ab', 'BAD_ID', 'A'.repeat(33), 'run id', '-abc']) {
    expect(codeOf(() => validateRunId(runId))).toBe('RUN_ID_INVALID')
  }
  expect(validateRunId('base008-abc-a')).toBe('base008-abc-a')
  expect(codeOf(() => resolveWorkspace(undefined))).toBe('WORKSPACE_REQUIRED')
  expect(codeOf(() => assertPathInside('/tmp/base', '/tmp/outside/file', 'PATH_ESCAPE', 'escape'))).toBe(
    'PATH_ESCAPE',
  )
  expect(assertPathInside('/tmp/base', '/tmp/base/a', 'PATH_ESCAPE', 'escape')).toBe('/tmp/base/a')
  expect(codeOf(() => assertLoopbackUrl('postgresql://u:p@db.prod.example:5432/app', 'postgres'))).toBe(
    'PRODUCTION_URL_REJECTED',
  )
  expect(codeOf(() => assertLoopbackUrl('mysql://u:p@127.0.0.1/app', 'postgres'))).toBe(
    'POSTGRES_URL_INVALID',
  )
  expect(codeOf(() => assertLoopbackUrl('postgresql://u:p@127.0.0.1:5432/', 'postgres'))).toBe(
    'POSTGRES_URL_INVALID',
  )
  expect(codeOf(() => assertLoopbackUrl('redis://:p@remote.example:6379/0', 'redis'))).toBe(
    'PRODUCTION_URL_REJECTED',
  )
  expect(assertLoopbackUrl('postgresql://u:p@127.0.0.1:5432/app', 'postgres').hostname).toBe('127.0.0.1')
  expect(codeOf(() => assertLoopbackHttpUrl('https://api.example.com/v1', '服务'))).toBe(
    'PRODUCTION_URL_REJECTED',
  )
  expect(codeOf(() => assertLoopbackHttpUrl('http://u:p@127.0.0.1:3000/', '服务'))).toBe('HTTP_URL_INVALID')
  expect(assertLoopbackHttpUrl('http://127.0.0.1:3000/health', '服务').port).toBe('3000')
})

test('凭据脱敏、模版扫描与证据读取校验', async () => {
  const secrets = testBatchSecrets()
  const values = secretValuesOf(secrets)
  expect(values).toContain('admin-password')
  expect(values).toContain('multi-password')
  expect(values).toContain('worker-token-value')
  const redacted = redactSecrets(
    'postgresql://user:secret@127.0.0.1/db Bearer abc.def.ghi ?sig=abcdef123',
    values,
  )
  expect(redacted).not.toContain('secret')
  expect(redactSecrets('prefix worker-token-value suffix', values)).toBe('prefix *** suffix')
  expect(codeOf(() => assertNoSecrets('postgresql://u:p@127.0.0.1/db', []))).toBe('EVIDENCE_SECRET_LEAK')
  expect(codeOf(() => assertNoSecrets('Bearer a.b.c', []))).toBe('EVIDENCE_SECRET_LEAK')
  expect(codeOf(() => assertNoSecrets('https://x.test/?sig=abcdef123', []))).toBe('EVIDENCE_SECRET_LEAK')
  expect(codeOf(() => assertNoSecrets('contains super-secret-value', ['super-secret-value']))).toBe(
    'EVIDENCE_SECRET_LEAK',
  )
  expect(codeOf(() => assertNoSecrets('safe text', ['super-secret-value']))).toBeUndefined()
  const { dir, cleanup } = tempDir()
  try {
    const safePath = `${dir}/evidence.json`
    const { writeFileSync } = await import('node:fs')
    writeFileSync(safePath, JSON.stringify({ testRunId: 'run-a', ok: true }))
    await expect(readEvidenceForRun(safePath, 'run-a')).resolves.toMatchObject({ testRunId: 'run-a' })
    await expect(readEvidenceForRun(undefined, 'run-a')).rejects.toMatchObject({ code: 'EVIDENCE_REQUIRED' })
    await expect(readEvidenceForRun(`${dir}/missing.json`, 'run-a')).rejects.toMatchObject({
      code: 'EVIDENCE_MISSING',
    })
    await expect(readEvidenceForRun(safePath, 'run-b')).rejects.toMatchObject({ code: 'EVIDENCE_MISMATCH' })
  } finally {
    cleanup()
  }
})

test('批次命名、随机密钥与夹具计划可重复且相互隔离', () => {
  const dbName = batchDatabaseName('base008-unit-a')
  expect(dbName).toMatch(/^optisensus_test_int_[0-9a-f]{16}$/u)
  expect(batchDatabaseName('base008-unit-b')).not.toBe(dbName)
  expect(batchLabelOf('base008-unit-a')).toMatch(/^int[0-9a-f]{12}$/u)
  const userIds = { ic: 'uid-ic', cy: 'uid-cy', jm: 'uid-jm', multi: 'uid-multi' }
  const plan = buildFixturePlan('base008-unit-a', userIds)
  expectPlanShape(plan)
  expect(buildFixturePlan('base008-unit-a', userIds).scopes).toEqual(plan.scopes)
  const other = buildFixturePlan('base008-unit-b', userIds)
  expect(other.scopes[0]?.assetId).not.toBe(plan.scopes[0]?.assetId)
  expect(other.scopes[0]?.versions[0]?.sha256).not.toBe(plan.scopes[0]?.versions[0]?.sha256)
})

test('合成管理员只绑定本批本人空间的开通号，多台分别授权且不继承旧批授权', () => {
  const users = { ic: 'a', cy: 'b', jm: 'c', multi: 'd' }
  const { rows, scopes } = buildFixturePlan('roles-current', users)
  const previous = buildFixturePlan('roles-previous', users).rows.workbenchEntitlements
  for (const member of rows.memberships) {
    const own = scopes.filter((scope) => scope.userId === member.userId)
    expect(own).toHaveLength(member.userId === users.multi ? 3 : 1)
    const grants = own.map((scope) => {
      expect(scope.workspaceId).toBe(member.workspaceId)
      const opening = rows.workbenchEntitlements.find((row) => row.ownerNamespace === scope.ownerNamespace)
      expect(opening).toMatchObject({ workspaceId: member.workspaceId, workbench: scope.workbench })
      expect(opening?.id).toBeTypeOf('string')
      expect(previous.some((row) => row.id === opening?.id)).toBe(false)
      return [opening?.id, 'admin']
    })
    expect(member.workbenchRoles).toEqual(Object.fromEntries(grants))
    expect(member).not.toHaveProperty('role')
  }
})

test('服务令牌与双身份授权签名可校验且 jti 不重复', () => {
  const { manifest, secrets, primaryPublicPem, secondPublicPem } = testRuntimeFixture()
  const primary = signActorToken({
    manifest,
    runtimeSecrets: secrets,
    actor: 'primary',
    ownerNamespace: primaryNamespaceOf('unit-run'),
    actorId: 'actor-primary',
    scope: FULL_SERVICE_SCOPE,
  })
  const second = signActorToken({
    manifest,
    runtimeSecrets: secrets,
    actor: 'second',
    ownerNamespace: secondNamespaceOf('unit-run'),
    actorId: 'actor-second',
    scope: 'platform.probe',
  })
  expectValidToken(primary.token, primaryPublicPem)
  expectValidToken(second.token, secondPublicPem)
  expect(primary.claims).toMatchObject({
    clientId: 'primary-client',
    ownerNamespace: 'ns_unit-run_primary',
    actorId: 'actor-primary',
    scope: FULL_SERVICE_SCOPE,
  })
  expect(primary.claims.exp - primary.claims.iat).toBe(30)
  const again = signServiceToken({
    privateKeyPem: secrets.primaryPrivateKeyPem,
    keyId: 'primary-kid',
    clientId: 'primary-client',
    issuer: manifest.identity.issuer,
    audience: manifest.identity.audience,
    environment: 'test',
    tenantId: 'synthetic-tenant',
    ownerNamespace: 'ns_unit-run_primary',
    scope: 'platform.probe',
    ttlSeconds: 60,
  })
  expect(again.claims.jti).not.toBe(primary.claims.jti)
  expect(again.claims.exp - again.claims.iat).toBe(60)
  expect(second.claims).toMatchObject({
    clientId: 'second-client',
    ownerNamespace: 'ns_unit-run_second',
    scope: 'platform.probe',
  })
})

test('合成 PNG、哈希与预检缺依赖检查项可报告', () => {
  const png = syntheticPng('base008-sample!!')
  expect(png).toHaveLength(24)
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  expect(png.subarray(8).toString('utf8')).toBe('base008-sample!!')
  expect(sha256Hex(png)).toBe(createHash('sha256').update(png).digest('hex'))
  expect(() => syntheticPng('too-short')).toThrow('合成 PNG 标记须为 16 字节')
  const okDoctor = parseDoctorOutput(0, '✓ Node.js　26.14.0\n✓ ffmpeg　ok', '')
  expect(okDoctor.failedChecks).toEqual([])
  expect(okDoctor.checks).toHaveLength(2)
  const missing = parseDoctorOutput(1, '', "Error: Cannot find package 'left-pad' imported from x")
  expect(missing.failedChecks.some((item) => item.name === '依赖 left-pad')).toBe(true)
  const chrome = parseDoctorOutput(
    1,
    '',
    "Error: browserType.launch: Executable doesn't exist. Playwright Chromium 请确认已安装",
  )
  expect(chrome.failedChecks.some((item) => item.name === 'Chromium')).toBe(true)
  const generic = parseDoctorOutput(2, '', 'unexpected failure')
  expect(generic.failedChecks.some((item) => item.name === 'doctor')).toBe(true)
  const marked = parseDoctorOutput(0, '✗ Redis　未运行', '')
  expect(marked.failedChecks).toHaveLength(1)
})

test('业务联调身份只有业务探活、媒体调用和对象读写，Worker 另用独立凭据', () => {
  expect(FULL_SERVICE_SCOPE.split(' ')).toEqual([
    'platform.probe',
    'media.execute',
    'storage.read',
    'storage.write',
  ])
})
