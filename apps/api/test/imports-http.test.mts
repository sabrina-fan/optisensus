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
