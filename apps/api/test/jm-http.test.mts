import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { runLibraryNamingScenario, runTrashDefaultScenario } from './support/jm-http-library-scenarios.mts'
import { runUploadFailureScenario, runUploadRulesScenario } from './support/jm-http-upload-scenarios.mts'
import { runApplyScenario, runAuthorizationScenario } from './support/jm-http-apply-scenarios.mts'
import { runDefaultAutoApplyScenario } from './support/jm-http-default-scenarios.mts'
import { runCopyIsolationScenario } from './support/jm-http-copy-scenarios.mts'
import { runAccessIsolationScenario } from './support/jm-http-access-scenarios.mts'
import { runNarrationScenario } from './support/jm-http-narration-scenarios.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import { createReadyLibrary } from './support/jm-http-fixtures.mts'
import {
  applyLibrary,
  assertJmError,
  createTask,
  getTask,
  setDefaultLibrary,
  taskBody,
  taskOf,
} from './support/jm-http-flow.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦素材库 API',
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

test('素材库命名缺省、重命名校验与授权范围创建校验', async () => {
  await runLibraryNamingScenario(jmContext())
})

test('默认值仅就绪可设，确认删除、回收站倒序与恢复保留资产且不恢复默认', async () => {
  await runTrashDefaultScenario(jmContext())
})

test('上传命名规范化、格式大小拒绝、续签、摘要校验、幂等完成与库内替换释放旧 hold', async () => {
  await runUploadRulesScenario(jmContext(), env.platform)
})

test('平台完成、持有与释放故障后的隔离补偿与重试', async () => {
  await runUploadFailureScenario(jmContext(), env.platform)
})

test('套用素材模板不覆盖语速、预算、文案和分段，并拒绝锁定任务', async () => {
  await runApplyScenario(jmContext())
})

test('用途、到期时间、外发与项目授权范围校验', async () => {
  await runAuthorizationScenario(jmContext())
})

test('默认素材自动套用，并在不匹配、过期、锁定或授权不含项目时跳过', async () => {
  await runDefaultAutoApplyScenario(jmContext(), env.platform)
})

test('库替换、删除与恢复后已有副本和新增引用分别隔离', async () => {
  await runCopyIsolationScenario(jmContext(), env.platform)
})

test('认证、跨工作台跨项目、只读角色、非即梦工作台与身份字段篡改均被拒绝', async () => {
  await runAccessIsolationScenario(jmContext())
})

test('授权模型与预算查询脱敏、任务草稿编辑重开、生成前检查与拒绝保留草稿', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runNarrationScenario(jmContext(), env.modelsSimulator)
})

test('历史口播后段仅有提交或费用标记时，手动与默认套用均不得改绑整单素材', async () => {
  const ctx = jmContext()
  const group = await createSyntheticGroup(ctx, 'jm-history-lock', 'jm')
  const project = await createNamedProject(ctx, group, '历史口播')
  const library = await createReadyLibrary(ctx, group, { name: '新素材', seed: 82 })
  const selection = { libraryId: library.id }
  const markers = [
    { status: 'submitted' },
    { status: 'submitting' },
    { status: 'uncertain' },
    { cost: 12 },
    { submitted_at: '2026-12-26T00:00:00Z' },
    { record_key: 'synthetic-prior' },
  ]
  const create = async (marker: Record<string, unknown>) => {
    const segments = [
      { index: 1, text: '首段。', file: null },
      { index: 2, text: '后段。', file: null, ...marker },
    ]
    const body = taskBody({ script: '首段。后段。', spent: 0, segments })
    return taskOf(await createTask(ctx, group, project.id, body), 201)
  }
  for (const marker of markers) {
    const task = await create(marker)
    const response = await applyLibrary(ctx, group, project.id, task.id, selection)
    assertJmError(response, group, 409, 'JM_TASK_LOCKED')
    assert.deepEqual(taskOf(await getTask(ctx, group, project.id, task.id), 200), task)
  }
  assert.equal((await setDefaultLibrary(ctx, group, selection)).status, 200)
  for (const marker of markers) {
    const task = await create(marker)
    assert.equal(task.libraryId, null)
    assert.equal(task.version, 1)
    assert.equal(task.media.person, null)
    assert.equal(task.media.voice, null)
  }
  assert.equal((await create({ cost: 0 })).libraryId, library.id)
})
