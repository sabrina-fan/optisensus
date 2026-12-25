import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import type { TourBase } from './support/jm-007-tour-http-flow.mts'
import {
  tourAllGeneratedScenario,
  tourCatalogHistoryScenario,
  tourOptimizePendingScenario,
} from './support/jm-007-tour-http-scenarios.mts'
import { tourValidationPermissionScenario } from './support/jm-007-tour-http-guards.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦场景带看与局部优化 API',
    models: true,
  })
})

after(async () => {
  await env?.stop()
})

function jmContext(): PermissionContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

async function tourBaseOf(slug: string): Promise<TourBase> {
  const ctx = jmContext()
  const group = await createSyntheticGroup(ctx, `jm-007-${slug}`, 'jm')
  const project = await createNamedProject(ctx, group, `JM-007 ${slug} 合成带看项目`)
  return {
    ctx,
    group,
    project,
    simulator: env.modelsSimulator!,
    platform: env.platform,
  }
}

test('场景目录、带看任务创建、设置与分镜保存、原路线与历史回读', async () => {
  await tourCatalogHistoryScenario(await tourBaseOf('history'))
})

test('仅优化未生成段：首段已生成与部分生成，路线实际变化、连续性、摘要保留与冻结保护', async () => {
  await tourOptimizePendingScenario(await tourBaseOf('optimize'))
})

test('全部分段已有视频时优化拒绝、编辑锁定、原路线与视频摘要保留，非带看任务拒绝', async () => {
  await tourAllGeneratedScenario(await tourBaseOf('frozen'))
})

test('五类输入与约束校验、过期修订冲突、权限隔离与越权拒绝', async () => {
  await tourValidationPermissionScenario(await tourBaseOf('guards'))
})
