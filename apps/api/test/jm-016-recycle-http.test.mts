import { verifyPartialRestore, verifyReplay } from './support/jm-016-recycle-failure-scenario.mts'
import { after, before, test } from 'node:test'
import { databaseAdminUrl } from '@optisensus/database'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import {
  runRecycleConcurrentScenario,
  runRecycleCoreScenario,
  runRecycleFailureRestoreScenario,
  runRecyclePurgeScenario,
} from './support/jm-016-recycle-scenarios.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦任务回收站 API',
  })
})

after(async () => {
  await env?.stop()
})

function recycleBase() {
  const ctx: PermissionContext = {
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
  return {
    ctx,
    platform: env.platform,
    adminUrl: databaseAdminUrl(env.container.adminUrl, env.space.database),
  }
}

test('任务软删除移出活动列表并进入回收站，恢复保留文案/分段/素材版本与历史，冲突与重复操作幂等', async () => {
  await runRecycleCoreScenario(recycleBase())
})

test('恢复写入失败保持删除状态、版本和引用一致，可安全重试且不重复记录历史', async () => {
  await runRecycleFailureRestoreScenario(recycleBase())
})

test('仍被项目或其他任务引用的媒体受 hold 保护，释放后清理临时对象，失败可重试且重复清理幂等', async () => {
  await runRecyclePurgeScenario(recycleBase())
})

test('并发删除、恢复与清理保持幂等且只产生一次清理和版本递增', async () => {
  await runRecycleConcurrentScenario(recycleBase())
})

test('恢复后旧删除请求不能再删，编辑后重放保留新内容，跨轮请求冲突', async () => {
  await verifyReplay(recycleBase())
})

test('任务已恢复时并发重试只补一次回收追溯', async () => {
  await verifyPartialRestore(recycleBase(), true)
})

test('追溯已恢复时并发重试只恢复任务一次', async () => {
  await verifyPartialRestore(recycleBase(), false)
})
