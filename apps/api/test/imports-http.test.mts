import assert from 'node:assert/strict'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  roleForbiddenBody,
} from './support/permissions-http-flow.mts'
import { cyArchive, sha256Hex } from './support/imports-archive-fixtures.mts'
import {
  assertMediaHeld,
  assetTablesInScope,
  confirmOkOf,
  confirmRequest,
  importRowsInScope,
  mediaByMember,
  preflightOkOf,
  preflightRequest,
  preflightRowsInScope,
  projectListOf,
  readImportedMediaBytes,
  rejectedReportOf,
  uploadCreateCount,
} from './support/imports-http-fixtures.mts'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { provisionTestSpace, syntheticBatch, type RolePasswords, type TestSpace } from '@optisensus/database'
import { startTestPostgres, type TestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../tools/dev/services-harness.mts'
import { createApiClient } from './support/identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
} from './support/identity-http-fixtures.mts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './support/assets-platform-stub.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import {
  runIdempotencyScenario,
  runThreeFormatsScenario,
  runVersionConflictScenario,
} from './support/imports-http-success.mts'
import { runReuseTypeMismatchScenario, runSameScopeReuseScenario } from './support/imports-http-reuse.mts'
import {
  runCompensationScenario,
  runCrossScopeIsolationScenario,
  runAuthorizationScenario,
} from './support/imports-http-safety.mts'
import { runConfirmMismatchScenario, runRejectedArchivesScenario } from './support/imports-http-rejection.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

let container: TestPostgres
let space: TestSpace
let running: RunningProcess
let platform: AssetsPlatformStub
let base: string

before(async () => {
  platform = await startAssetsPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    partSizeBytes: 8,
  })
  container = await startTestPostgres()
  const passwords: RolePasswords = createRolePasswords()
  space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: syntheticDatabaseName(),
    passwords,
    batch: syntheticBatch('imports'),
  })
  const env = space.runtimeEnv
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({
      ...process.env,
      OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
      NODE_ENV: 'production',
      OPTISENSUS_API_HOST: '127.0.0.1',
      OPTISENSUS_API_PORT: String(port),
      TC_PLATFORM_BASE_URL: platform.url,
      TC_PLATFORM_READY_TIMEOUT_MS: '1500',
      OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL,
      OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL,
      OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL,
      OPTISENSUS_ASSETS_DATABASE_URL: env.OPTISENSUS_ASSETS_DATABASE_URL,
      OPTISENSUS_TEMPLATES_DATABASE_URL: env.OPTISENSUS_TEMPLATES_DATABASE_URL,
      OPTISENSUS_CANVAS_DATABASE_URL: env.OPTISENSUS_CANVAS_DATABASE_URL,
      OPTISENSUS_IMPORTS_DATABASE_URL: env.OPTISENSUS_IMPORTS_DATABASE_URL,
      OPTISENSUS_SESSION_SECRET: sessionSecret,
      OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
      OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
      OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
      OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
      OPTISENSUS_SERVICE_JWT_KEY_ID: identityConfig.keyId,
      OPTISENSUS_SERVICE_JWT_ISSUER: identityConfig.issuer,
      OPTISENSUS_SERVICE_JWT_AUDIENCE: identityConfig.audience,
      OPTISENSUS_SERVICE_JWT_CLIENT_ID: identityConfig.clientId,
      OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
      OPTISENSUS_SERVICE_JWT_TENANT_ID: identityConfig.tenantId,
      OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identityConfig.ownerNamespace,
      OPTISENSUS_SERVICE_JWT_SCOPE: identityConfig.scope,
      OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '历史工程导入 API',
  })
  running = started.running
  base = `http://127.0.0.1:${started.port}`
})

after(async () => {
  await running?.stop().catch(() => undefined)
  await container?.stop().catch(() => undefined)
  await platform?.close().catch(() => undefined)
})

function importContext(): PermissionContext {
  return {
    client: createApiClient(base),
    authUrl: space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

test('三类合法历史工程归档预检并确认导入，登记项目、素材引用、版本与导入报告', async () => {
  await runThreeFormatsScenario(importContext(), space, platform)
})

test('缺失媒体、路径越界、符号链接、损坏包、错摘要、错版本与不支持格式预检拒绝且无写入', async () => {
  await runRejectedArchivesScenario({ ctx: importContext(), space, platform })
})

test('同一归档重复预检与重复确认保持幂等且不新增项目、素材或上传', async () => {
  await runIdempotencyScenario(importContext(), space, platform)
})

test('同来源同版本不同内容报冲突，新来源版本创建新项目并复用版本而不覆盖旧引用', async () => {
  await runVersionConflictScenario(importContext(), space, platform)
})

test('同范围同摘要同版本素材复用存储与版本并保留旧项目引用', async () => {
  await runSameScopeReuseScenario(importContext(), space, platform)
})

test('同摘要但声明类型不同不复用存储版本', async () => {
  await runReuseTypeMismatchScenario(importContext(), space, platform)
})

test('确认归档与预检不一致时拒绝且预检保持可重试', async () => {
  await runConfirmMismatchScenario({ ctx: importContext(), space, platform })
})

test('平台完成或持有失败时补偿回滚、不留半个项目且预检可重试成功', async () => {
  await runCompensationScenario({ ctx: importContext(), space, platform })
})

test('跨空间与跨工作台不复用素材且不能读取对方导入记录或素材版本', async () => {
  await runCrossScopeIsolationScenario({ ctx: importContext(), space, platform })
})

test('viewer 只读、外部成员与匿名访问被拒，篡改身份字段输入被拒', async () => {
  await runAuthorizationScenario({ ctx: importContext(), space, platform })
})

test('CY 双音频成员拒绝预检，不写项目或上传，日志路径不回显', async () => {
  const ctx = importContext()
  const group = await createSyntheticGroup(ctx, 'mig004-conflict', 'cy')
  const before = uploadCreateCount(platform)
  const archive = cyArchive({
    audio: 'take.wav',
    extra: [{ name: 'project/public/take.wav', data: 'different' }],
  })
  const response = await preflightRequest(ctx, group, archive)
  const report = rejectedReportOf(response)
  assert.ok(
    report.findings.some((f) => f.code === 'AMBIGUOUS_MEDIA' && f.location === 'project/data.json#audio'),
  )
  assert.doesNotMatch(response.text, /Users|AppData|demo-node/u)
  assert.deepEqual(await preflightRowsInScope(space, group), [])
  assert.deepEqual(await importRowsInScope(space, group), [])
  assert.deepEqual(await projectListOf(ctx, group), [])
  assert.equal(uploadCreateCount(platform), before)
})

async function cyViewerCookie(
  ctx: PermissionContext,
  group: Awaited<ReturnType<typeof createSyntheticGroup>>,
) {
  const viewer = await createActiveAccount(ctx, 'mig004-viewer@example.test', '合成只读成员')
  const invite = await inviteMember(ctx, group.account.cookie, group.workspaceId, viewer.email, 'viewer')
  await acceptInvitation(ctx, viewer.cookie, invite)
  return viewer.cookie
}

function assertCyWarnings(pre: ReturnType<typeof preflightOkOf>) {
  const paths = pre.findings.filter((f) => f.code === 'LOCAL_PATH')
  assert.deepEqual(
    paths.map((f) => [f.location, f.severity, f.message]),
    [
      ['project/render.log:1', 'warning', '包含本机绝对路径：[REDACTED]'],
      ['project/render.log:2', 'warning', '包含本机绝对路径：[REDACTED]'],
    ],
  )
}

test('CY 命名音频经授权确认后可逐字节回读，重复确认不重传且库中无日志路径', async () => {
  const ctx = importContext()
  const group = await createSyntheticGroup(ctx, 'mig004-named', 'cy')
  const data = Buffer.from('synthetic wav payload')
  const name = 'project/public/take.wav'
  const archive = cyArchive({
    audio: 'take.wav',
    audioMember: false,
    omit: ['project/render.log'],
    extra: [
      { name, data },
      {
        name: 'project/render.log',
        data: 'render C:/Users/demo/AppData/Local/demo-node\nrender /home/synthetic-path/sample',
      },
    ],
  })
  const cookie = await cyViewerCookie(ctx, group)
  const before = uploadCreateCount(platform)
  const pre = preflightOkOf(await preflightRequest(ctx, group, archive))
  assert.equal(pre.expectedWrites.uploads, 3)
  assert.deepEqual(
    pre.localPaths,
    [1, 2].map((line) => ({ location: 'project/render.log:' + line, value: '[REDACTED]' })),
  )
  assertCyWarnings(pre)
  for (const denied of [
    await preflightRequest(ctx, group, archive, { cookie }),
    await confirmRequest(ctx, group, pre.id, archive, { cookie }),
  ]) {
    assert.equal(denied.status, 403)
    assert.deepEqual(denied.body, roleForbiddenBody)
  }
  assert.equal(uploadCreateCount(platform), before)
  const first = confirmOkOf(await confirmRequest(ctx, group, pre.id, archive), false).imports[0]!
  const audio = mediaByMember(first, name)
  assert.equal(audio.sha256, sha256Hex(data))
  assert.equal(audio.mimeType, 'audio/wav')
  assertMediaHeld(platform, audio)
  assert.deepEqual(await readImportedMediaBytes(ctx, group, first.project.id, audio), data)
  const assets = await assetTablesInScope(space, group)
  const again = confirmOkOf(await confirmRequest(ctx, group, pre.id, archive), true)
  assert.equal(again.imports[0]?.id, first.id)
  assert.deepEqual(await assetTablesInScope(space, group), assets)
  assert.equal(uploadCreateCount(platform), before + 3)
  const rows = await importRowsInScope(space, group)
  const preflights = await preflightRowsInScope(space, group)
  assert.equal(rows.length, 1)
  assert.equal(preflights.length, 1)
  assert.equal((await projectListOf(ctx, group)).length, 1)
  assert.doesNotMatch(
    JSON.stringify([pre, first, again, rows, preflights, assets, ctx.output()]),
    /AppData|demo-node|synthetic-path/u,
  )
})
