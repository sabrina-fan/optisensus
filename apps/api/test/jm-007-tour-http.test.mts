import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import assert from 'node:assert/strict'
import { jmSend, jmTaskPath, taskOf, updateTask } from './support/jm-http-flow.mts'
import {
  createTourTask,
  getTourTask,
  TOUR_SEGMENTS,
  snapshotSegments,
  readTour,
  tourTaskPath,
  tourDetailOf,
  saveTour,
  tourRows,
  type TourBase,
} from './support/jm-007-tour-http-flow.mts'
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

test('仅优化未生成段：首段已生成与部分生成，有效路线保留、连续性、摘要保留与冻结保护', async () => {
  await tourOptimizePendingScenario(await tourBaseOf('optimize'))
})

test('全部分段已有视频时优化拒绝、编辑锁定、原路线与视频摘要保留，非带看任务拒绝', async () => {
  await tourAllGeneratedScenario(await tourBaseOf('frozen'))
})

test('五类输入与约束校验、过期修订冲突、权限隔离与越权拒绝', async () => {
  await tourValidationPermissionScenario(await tourBaseOf('guards'))
})

test('带看历史摘要只传版本、路线与摘要，完整快照可独立回读并保留原词', async () => {
  const base = await tourBaseOf('history-summary')
  const task = await createTourTask(base)
  const saved = await saveTour(base, task.id, { expectedVersion: task.version, plan: tourRows() })
  assert.equal(saved.status, 200)
  const path = tourTaskPath(base.group, base.project.id, task.id)
  const response = await jmSend(base.ctx, base.group, 'GET', path + '?history=summary')
  const summary = tourDetailOf(response)
  const full = tourDetailOf(await readTour(base, task.id))
  assert.deepEqual(summary.snapshot, full.snapshot)
  assert.deepEqual(summary.segments, full.segments)
  const versions = full.route_versions as { snapshot: Record<string, unknown> }[]
  assert.equal(versions.length, 2)
  assert.ok(JSON.stringify(versions[0]!.snapshot).includes('本段唯一服装'))
  const brief = (summary.route_versions as { snapshot: Record<string, unknown> }[]).map((r) => r.snapshot)
  assert.deepEqual(
    brief,
    versions.map(({ snapshot }) => ({
      kind: 'tour_route_summary',
      digest: snapshot.digest,
      route_plan: snapshot.route_plan,
    })),
  )
  const history = await jmSend(base.ctx, base.group, 'GET', path + '/history?history=summary')
  assert.equal(history.status, 200)
  const result = history.body as Record<string, unknown>
  assert.deepEqual(result.route_versions, summary.route_versions)
  assert.deepEqual(result.operations, summary.operations)
  const operations = result.operations as Record<string, unknown>[]
  assert.deepEqual(operations[0]!.after_snapshot, brief[0])
  assert.deepEqual(operations[0]!.before_snapshot, brief[1])
  assert.equal(operations[1]!.before_snapshot, null)
  assert.ok(!history.text.includes('本段唯一服装'))
  assert.ok(history.text.length < response.text.length / 2)
})

test('只改带看基础服装也要更新分镜、当前提示词和快照，保留原始版本', async () => {
  const base = await tourBaseOf('outfit-only')
  const task = await createTourTask(base, { wardrobe: '湖蓝外套' })
  const before = tourDetailOf(await readTour(base, task.id))
  assert.ok(JSON.stringify(before.snapshot).includes('本段唯一服装：湖蓝外套。'))
  const edited = taskOf(
    await updateTask(base.ctx, base.group, base.project.id, task.id, {
      name: task.name,
      script: task.script,
      scene: task.scene,
      speed: task.speed,
      budget: task.budget,
      expectedVersion: task.version,
      wardrobe: '杏色外套',
    }),
    200,
  )
  assert.equal(edited.wardrobe, '杏色外套')
  const after = tourDetailOf(await readTour(base, task.id))
  assert.equal(after.route_version, 2)
  assert.ok(JSON.stringify(after.snapshot).includes('本段唯一服装：杏色外套。'))
  assert.ok(!JSON.stringify(after.snapshot).includes('湖蓝外套'))
  const versions = after.route_versions as { snapshot: unknown }[]
  assert.equal(versions.length, 2)
  assert.deepEqual(versions[1]?.snapshot, before.snapshot)
  assert.deepEqual(versions[0]?.snapshot, after.snapshot)
})

test('保存分段拒绝过短步行路线，原版本和其他段换装不变，最短时长仍可保存', async () => {
  const base = await tourBaseOf('keep-route')
  const task = await createTourTask(base)
  const plan = tourRows()
  plan[0] = { area: 'production', movement: 'walk', end_area: 'inspection' }
  plan[1] = { area: 'display', movement: 'stay', outfit_mode: 'custom', outfit_custom: '蓝色工装外套' }
  const saved = await saveTour(base, task.id, { expectedVersion: task.version, plan })
  assert.equal(saved.status, 200)
  const before = await getTourTask(base, task.id)
  const route = tourDetailOf(await readTour(base, task.id))
  const path = jmTaskPath(base.group, base.project.id) + '/' + task.id + '/segments'
  const resize = (duration: number) =>
    jmSend(base.ctx, base.group, 'PUT', path, {
      expectedVersion: before.version,
      segments: TOUR_SEGMENTS.map((row, i) => (i === 0 ? { ...row, duration } : row)),
    })
  const rejected = await resize(10)
  assert.equal(rejected.status, 400)
  assert.deepEqual(rejected.body, {
    code: 'JM_TOUR_PLAN_INVALID',
    message: '这条路线建议至少16秒，请选择较近终点、延长本段或留在本区域',
  })
  assert.deepEqual(await getTourTask(base, task.id), before)
  assert.deepEqual(tourDetailOf(await readTour(base, task.id)), route)
  const updated = taskOf(await resize(16), 200)
  assert.equal(updated.version, before.version + 1)
  const after = tourDetailOf(await readTour(base, task.id))
  assert.equal(after.route_version, 3)
  const rows = snapshotSegments(after)
  assert.equal(rows[0]?.duration, 16)
  assert.equal(rows[0]?.end_area, 'inspection')
  assert.equal(rows[1]?.area, 'display')
  assert.equal(rows[1]?.outfit_custom, '蓝色工装外套')
})
