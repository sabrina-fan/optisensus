import { existsSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { writeSafeEvidence } from './evidence.mts'
import { tempDir, testBatchSecrets, testRuntimeFixture } from './integration-test-helpers.mts'
import { verifyRefusals } from './refusals.mts'
import { assertIdempotentPrepare, cleanupIssues, inspectSummary } from './run-check.mts'
import { IntegrationError, readJsonRecord, secretValuesOf } from './safety.mts'
import {
  buildBusinessApiEnv,
  buildBusinessWorkerEnv,
  buildPlatformApiEnv,
  buildWebEnv,
  buildWorkerEnv,
  serviceUrls,
  workerWorkDir,
  type ServiceTarget,
} from './service-env.mts'

function serviceTarget(runId = 'unit-run', dir = '/tmp/workspace'): ServiceTarget {
  const { manifest, secrets: runtimeSecrets } = testRuntimeFixture(runId)
  return {
    runId,
    workspace: dir,
    databaseName: `optisensus_test_int_${runId}`,
    ports: { platformApi: 4101, platformWorker: 4102, businessApi: 4103, web: 4104 },
    secrets: testBatchSecrets(runId),
    manifest,
    runtimeSecrets,
  }
}

function parseJson<T>(value: string): T {
  return JSON.parse(value) as T
}

function errorCodeOf(fn: () => unknown): string | undefined {
  try {
    fn()
    return undefined
  } catch (error) {
    return error instanceof IntegrationError ? error.code : 'UNKNOWN'
  }
}

function prepareResult(runId: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    testRunId: runId,
    databaseName: 'optisensus_test_int_abc',
    servicePorts: { platformApi: 4101, platformWorker: 4102, businessApi: 4103, web: 4104 },
    business: {
      countsBefore: { users: 4 },
      countsAfter: { users: 4 },
      createdRows: { workspaces: 4 },
      createdAuthUsers: 0,
      createdTotal: 0,
    },
    runtime: {
      reused: true,
      queuePrefix: `platform:test:${runId}:`,
      namespacePrefix: `ns_${runId}_`,
      objectPrefix: `runtime/storage/objects/${runId}/`,
      recordPrefix: `integration:${runId}:`,
      storageRoot: `runtime/storage/objects/${runId}`,
      tmpDir: `runtime/tmp/${runId}`,
    },
    ...patch,
  }
}

function inspectFixture(runId: string): Record<string, unknown> {
  return {
    testRunId: runId,
    started: false,
    storageFiles: 0,
    tmpFiles: 0,
    business: { databaseExists: true },
    controls: { pass: true },
    runtime: {
      status: 'ok',
      cleaned: false,
      remaining: { executions: 2, platformRecords: 3, storageRows: 1, files: 2, redisKeys: 3 },
    },
  }
}

function cleanupFixture(second: boolean): Record<string, unknown> {
  const runtimeRemaining = { executions: 0, platformRecords: 0, storageRows: 0, files: 0, redisKeys: 0 }
  const deletedRuntime = second
    ? { records: 0, storageRows: 0, files: 0, redisKeys: 0 }
    : { records: 3, storageRows: 1, files: 2, redisKeys: 3 }
  return {
    status: 'ok',
    testRunId: 'unit-run-a',
    alreadyClean: second,
    deleted: { runtime: deletedRuntime, businessDatabaseDropped: !second },
    runtime: { cleanupAlreadyClean: second },
    businessDatabase: second ? { alreadyAbsent: true } : { dropped: true },
    controls: { pass: true },
    remaining: {
      runtime: runtimeRemaining,
      businessDatabaseExists: false,
      controlsPass: true,
    },
    failures: [],
  }
}

test('服务环境变量按角色注入且敏感值不泄露到其他进程', () => {
  const target = serviceTarget()
  const runtimeSecrets = target.runtimeSecrets
  const primaryPublicPem = target.manifest.identity.primary.publicKey
  const api = buildPlatformApiEnv(target)
  const worker = buildWorkerEnv(target)
  const business = buildBusinessApiEnv(target)
  const businessWorker = buildBusinessWorkerEnv(target)
  const web = buildWebEnv(target)
  expect(api.PLATFORM_SERVICE_JWT_PUBLIC_KEY).toBe(target.manifest.identity.primary.publicKey)
  expect(Object.values(api).some((value) => value.includes(runtimeSecrets.primaryPrivateKeyPem))).toBe(false)
  expect(Object.keys(api).some((key) => key.includes('PRIVATE_KEY'))).toBe(false)
  expect(primaryPublicPem).toBe(target.manifest.identity.primary.publicKey)
  expect(JSON.stringify([api, worker, web])).not.toContain('PRIVATE KEY')
  expect(api.PLATFORM_EXECUTION_DISPATCH).toBe('external')
  expect(parseJson<Record<string, unknown>>(api.PLATFORM_CAPACITY_POLICY ?? '')).toEqual({
    apps: { 'ns_unit-run_primary': { maxActive: 1, maxQueued: 1 } },
  })
  expect(api.PLATFORM_FFMPEG_PATH).toBeUndefined()
  expect(worker.PLATFORM_FFMPEG_PATH).toBe('ffmpeg')
  expect(worker.PLATFORM_FFPROBE_PATH).toBe('ffprobe')
  expect(worker.PLATFORM_WORKER_WORK_DIR).toBe(workerWorkDir(target.workspace))
  expect(worker.PLATFORM_SERVICE_JWT_PUBLIC_KEY).toBeUndefined()
  expect(business.OPTISENSUS_SERVICE_JWT_PRIVATE_KEY).toBe(runtimeSecrets.primaryPrivateKeyPem)
  expect(business.OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE).toBe('synthetic-owner')
  expect(business.OPTISENSUS_SERVICE_JWT_SCOPE).toBe('platform.probe')
  expect(business.TC_PLATFORM_BASE_URL).toBe('http://127.0.0.1:4101')
  expect(business.TC_PLATFORM_READY_TIMEOUT_MS).toBe('3000')
  expect(business.TC_PLATFORM_REQUEST_TIMEOUT_MS).toBe('30000')
  expect(businessWorker.OPTISENSUS_SERVICE_JWT_PRIVATE_KEY).toBe(runtimeSecrets.primaryPrivateKeyPem)
  expect(businessWorker.TC_PLATFORM_BASE_URL).toBe('http://127.0.0.1:4101')
  expect(businessWorker.OPTISENSUS_API_PORT).toBeUndefined()
  expect(businessWorker.OPTISENSUS_WORKER_LEASE_MS).toBe('15000')
  expect(web.OPTISENSUS_API_BASE_URL).toBe('http://127.0.0.1:4103')
  expect(web.OPTISENSUS_WEB_PORT).toBe('4104')
  expect(Object.values(web).some((value) => value.includes('PRIVATE KEY'))).toBe(false)
  expect(serviceUrls(target.ports)).toEqual({
    platformApi: 'http://127.0.0.1:4101',
    platformWorker: 'http://127.0.0.1:4102',
    businessApi: 'http://127.0.0.1:4103',
    web: 'http://127.0.0.1:4104',
  })
})

test('证据先校验脱敏后写入且拒绝泄漏凭据', async () => {
  const { dir, cleanup } = tempDir()
  try {
    const secrets = secretValuesOf(testBatchSecrets())
    const safePath = join(dir, 'nested', 'safe.json')
    await writeSafeEvidence(safePath, { testRunId: 'run-a', checks: { ok: true } }, secrets)
    expect(statSync(safePath).mode & 0o777).toBe(0o644)
    expect(await readJsonRecord(safePath, 'READ', 'safe')).toEqual({
      testRunId: 'run-a',
      checks: { ok: true },
    })
    const leakPath = join(dir, 'leak.json')
    await expect(
      writeSafeEvidence(leakPath, { value: 'postgresql://u:p@127.0.0.1/db' }, secrets),
    ).rejects.toMatchObject({
      code: 'EVIDENCE_SECRET_LEAK',
    })
    expect(existsSync(leakPath)).toBe(false)
    await expect(writeSafeEvidence(leakPath, { value: 'multi-password' }, secrets)).rejects.toMatchObject({
      code: 'EVIDENCE_SECRET_LEAK',
    })
    await expect(
      writeSafeEvidence(leakPath, { value: 'https://x.test/?sig=abcdef123' }, secrets),
    ).rejects.toMatchObject({
      code: 'EVIDENCE_SECRET_LEAK',
    })
    expect(existsSync(leakPath)).toBe(false)
  } finally {
    cleanup()
  }
})

test('CLI 对生产目标与缺证据请求全部拒绝且无副作用', async () => {
  const { dir, cleanup } = tempDir()
  try {
    const batchA = { runId: 'base008-unit-a', workspace: join(dir, 'ws-a'), evidence: join(dir, 'a.json') }
    const batchB = { runId: 'base008-unit-b', workspace: join(dir, 'ws-b'), evidence: join(dir, 'b.json') }
    writeFileSync(batchA.evidence, JSON.stringify({ testRunId: batchA.runId }))
    writeFileSync(batchB.evidence, JSON.stringify({ testRunId: batchB.runId }))
    const result = await verifyRefusals({
      repoRoot: process.cwd(),
      runtimeRoot: process.cwd(),
      workdir: dir,
      batchA,
      batchB,
    })
    expect(result.status).toBe('ok')
    expect(result.allRejected).toBe(true)
    expect(result.count).toBe(8)
    expect(result.failedNames).toEqual([])
    const cases = result.cases as Array<{ name: string; expectedCode: string }>
    expect(cases.map((item) => item.name)).toContain('cleanup_evidence_mismatch')
    const mismatch = cases.find((item) => item.name === 'cleanup_evidence_mismatch')
    expect(mismatch?.expectedCode).toBe('EVIDENCE_MISMATCH')
    const targetProd = cases.find((item) => item.name === 'run_target_production')
    expect(targetProd?.expectedCode).toBe('PRODUCTION_TARGET_REJECTED')
    expect(existsSync(join(dir, 'ws-refusal-prod'))).toBe(false)
    expect(existsSync(join(dir, 'run-refusal-prod'))).toBe(false)
  } finally {
    cleanup()
  }
})

test('幂等校验器识别重跑复用与数据漂移', () => {
  const first = prepareResult('unit-run-a', {
    runtime: {
      reused: false,
      queuePrefix: 'p',
      namespacePrefix: 'n',
      objectPrefix: 'o',
      recordPrefix: 'r',
      storageRoot: 's',
      tmpDir: 't',
    },
  })
  const second = prepareResult('unit-run-a', {
    runtime: {
      reused: true,
      queuePrefix: 'p',
      namespacePrefix: 'n',
      objectPrefix: 'o',
      recordPrefix: 'r',
      storageRoot: 's',
      tmpDir: 't',
    },
  })
  const summary = assertIdempotentPrepare(first, second)
  expect(summary).toMatchObject({
    reused: true,
    firstRuntimeReused: false,
    createdAuthUsers: 0,
    createdTotal: 0,
    countsUnchanged: true,
    runtimeStable: true,
  })
  expect(() =>
    assertIdempotentPrepare(first, prepareResult('unit-run-a', { servicePorts: { web: 9 } })),
  ).toThrow(IntegrationError)
  const drifted = prepareResult('unit-run-a', {
    business: { ...(second.business as object), createdAuthUsers: 1 },
  })
  expect(errorCodeOf(() => assertIdempotentPrepare(first, drifted))).toBe('IDEMPOTENCY_FAILED')
  const inspect = inspectSummary(inspectFixture('unit-run-a'))
  expect(inspect).toMatchObject({
    testRunId: 'unit-run-a',
    databaseExists: true,
    controlsPass: true,
    runtimeCleaned: false,
    storageFiles: 0,
    tmpFiles: 0,
  })
  expect(inspect.remaining).toEqual({
    executions: 2,
    platformRecords: 3,
    storageRows: 1,
    files: 2,
    redisKeys: 3,
  })
})

test('清理校验器识别首次、重复清理与失败残留', () => {
  expect(cleanupIssues('unit-run-a', cleanupFixture(false), false)).toEqual([])
  expect(cleanupIssues('unit-run-a', cleanupFixture(true), true)).toEqual([])
  expect(
    cleanupIssues('unit-run-a', { ...cleanupFixture(false), status: 'failed', failures: ['x'] }, false),
  ).not.toEqual([])
  expect(cleanupIssues('unit-run-a', cleanupFixture(false), true).length).toBeGreaterThan(0)
  expect(
    cleanupIssues(
      'unit-run-a',
      {
        ...cleanupFixture(false),
        deleted: {
          runtime: { records: 0, storageRows: 0, files: 0, redisKeys: 0 },
          businessDatabaseDropped: false,
        },
      },
      false,
    ).length,
  ).toBeGreaterThan(0)
  expect(
    cleanupIssues(
      'unit-run-a',
      {
        ...cleanupFixture(true),
        remaining: {
          runtime: { executions: 1, platformRecords: 0, storageRows: 0, files: 0, redisKeys: 0 },
          businessDatabaseExists: false,
          controlsPass: true,
        },
      },
      true,
    ).length,
  ).toBeGreaterThan(0)
})

test('执行身份按命名空间隔离且仅授予 media.worker', () => {
  const target = serviceTarget()
  const api = buildPlatformApiEnv(target)
  const primaryPublicPem = target.manifest.identity.primary.publicKey
  const clients = parseJson<Array<Record<string, unknown>>>(api.PLATFORM_SERVICE_JWT_CLIENTS ?? '')
  const workers = clients.filter((item) => item.identityType === 'media-worker')
  expect(new Set(workers.map((item) => item.ownerNamespace))).toEqual(
    new Set(['ns_unit-run_multi_ic', 'ns_unit-run_primary', 'ns_unit-run_second']),
  )
  expect(clients).toHaveLength(4)
  expect(
    new Set([...clients.map((item) => item.clientId), target.manifest.identity.primary.clientId]).size,
  ).toBe(5)
  expect(new Set([...clients.map((item) => item.publicKey), primaryPublicPem]).size).toBe(5)
  for (const grant of workers) {
    expect(grant.requiredScopes).toEqual(['media.worker'])
    expect(grant.allowedScopes).toEqual(['media.worker'])
    expect(grant.publicKey).toMatch(/^-----BEGIN PUBLIC KEY-----/u)
  }
  expect(clients[0]?.ownerNamespace).toBe('ns_unit-run_second')
  expect(clients[0]?.clientId).toBe('second-client')
})

test('IC-003 画布派生可申请 128 MiB 写授权，保留微型分片及中台默认媒体类型', () => {
  const api = buildPlatformApiEnv(serviceTarget())
  expect(Number(api.PLATFORM_STORAGE_MAX_OBJECT_BYTES)).toBe(128 * 1024 * 1024)
  expect(api.PLATFORM_STORAGE_PART_SIZE_BYTES).toBe('8')
  expect(api.PLATFORM_STORAGE_ALLOWED_CONTENT_TYPES).toBeUndefined()
})
