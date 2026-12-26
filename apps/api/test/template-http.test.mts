import assert from 'node:assert/strict'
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
  sessionSecret,
  syntheticDatabaseName,
  type FlowContext,
} from './support/identity-http-fixtures.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { listTemplates, readTemplateRecord } from './support/template-http-client.mts'
import {
  verifyTemplateAccessIsolation,
  verifyTemplateTypeIsolation,
} from './support/template-http-isolation.mts'
import { verifyTemplateLifecycle } from './support/template-http-lifecycle.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

let container: TestPostgres
let space: TestSpace
let running: RunningProcess
let base: string

type StartedApi = { running: RunningProcess; base: string }

async function startApi(): Promise<StartedApi> {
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
      OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL,
      OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL,
      OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL,
      OPTISENSUS_TEMPLATES_DATABASE_URL: env.OPTISENSUS_TEMPLATES_DATABASE_URL,
      OPTISENSUS_SESSION_SECRET: sessionSecret,
      OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
      OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
      OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
    }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '模板 API',
  })
  return {
    running: started.running,
    base: `http://127.0.0.1:${started.port}`,
  }
}

before(async () => {
  container = await startTestPostgres()
  const passwords: RolePasswords = createRolePasswords()
  space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: syntheticDatabaseName(),
    passwords,
    batch: syntheticBatch('template'),
  })
  const started = await startApi()
  running = started.running
  base = started.base
})

after(async () => {
  await running?.stop().catch(() => undefined)
  await container?.stop().catch(() => undefined)
})

function templateContext(): FlowContext {
  return {
    client: createApiClient(base),
    authUrl: space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: identityConfig,
    probes: [],
    output: () => running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

test('模板版本、并发更新、复制、停用与重启后的 PostgreSQL 持久化', async () => {
  const ctx = templateContext()
  const group = await createSyntheticGroup(ctx, 'sh006-life', 'ic')
  const latest = await verifyTemplateLifecycle(ctx, group)
  await running.stop()
  const restarted = await startApi()
  running = restarted.running
  base = restarted.base
  const restored = templateContext()
  const historical = await readTemplateRecord(restored, group, {
    templateId: latest.templateId,
    kind: 'workflow',
    version: latest.version,
    purpose: 'historical',
  })
  assert.deepEqual(historical.snapshot, latest.snapshot)
  assert.equal(historical.snapshotHash, latest.snapshotHash)
  const all = await listTemplates(restored, group, {
    kind: 'workflow',
    includeRetired: true,
  })
  assert.ok(all.some((item) => item.templateId === latest.templateId && item.status === 'retired'))
})

test('跨工作台、跨命名空间、篡改输入和只读角色均不能越权', async () => {
  const ctx = templateContext()
  await verifyTemplateTypeIsolation(ctx)
  await verifyTemplateAccessIsolation(ctx)
})
