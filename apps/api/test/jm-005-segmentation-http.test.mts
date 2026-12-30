import { filePaceScenario, fileRecoveryScenario } from './support/jm-005-pace-asr.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { syntheticClip } from './support/jm-014-composition-media.mts'
import { uploadBenchmark } from './support/jm-004-http-support.mts'
import {
  applyReadyLibrary,
  calibrateOf,
  calibrateTask,
  segmentationBase,
  createSegTask,
  legacyLongBody,
  SCRIPT_LONG,
  planTask,
  updateTaskOf,
  getTaskOf,
} from './support/jm-005-http-flow.mts'
import { createReadyLibrary } from './support/jm-http-fixtures.mts'
import { applyLibrary, taskOf, assertJmError } from './support/jm-http-flow.mts'

import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import {
  createTestFlowContext,
  startApiHttpTestEnvironment,
  type ApiHttpTestEnvironment,
} from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import type { NarrationBase } from './support/jm-http-narration-fixtures.mts'
import {
  balancedSegmentationScenario,
  segmentationGuardsScenario,
} from './support/jm-005-http-segmentation-scenarios.mts'
import {
  concurrentPaceCalibrationScenario,
  noValidVoiceScenario,
  paceAuthorizationPolicyScenario,
  paceCalibrationScenario,
  paceLanguageScenario,
  paceModelPolicyScenario,
} from './support/jm-005-http-pace-scenarios.mts'
import { manualSegmentsScenario } from './support/jm-005-http-manual-scenarios.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦语速校准与均衡分段 API',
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

async function baseOf(slug: string): Promise<NarrationBase> {
  return segmentationBase(jmContext(), env.modelsSimulator!, slug)
}

test('目标时长均衡分段、显式规划、版本冲突与回读', async () => {
  await balancedSegmentationScenario(await baseOf('seg'))
})

test('百炼校速只发一次转写，逐词计算且回读复用', filePaceScenario)

test('百炼校速切换档案后旧分析和中断转写仅查原单', fileRecoveryScenario)

test('从音色样本经 MP-006-V 测量语速并应用、记录与回读证据', async () => {
  await paceCalibrationScenario(await baseOf('pace'))
})

test('无有效人声明确提示并保留任务，补齐素材后可重试，锁定任务拒绝重规划', async () => {
  await noValidVoiceScenario(await baseOf('voice'))
})

test('并发与重试共用同一语速分析幂等键，只落一条成功记录', async () => {
  await concurrentPaceCalibrationScenario(await baseOf('concurrent'))
})

test('语速分析模型配置变化后不复用旧幂等结果', async () => {
  await paceModelPolicyScenario(await baseOf('pace-policy-model'))
})

test('语速分析授权撤销后拒绝且不提交，恢复后重新校验', async () => {
  await paceAuthorizationPolicyScenario(await baseOf('pace-policy-auth'))
})

test('手改单段可回读，重新计算与语速校准保留手改段', async () => {
  await manualSegmentsScenario(await baseOf('manual'))
})

test('规划失败保留草稿、同时改稿不一致拒绝、跨项目跨工作台与只读隔离', async () => {
  await segmentationGuardsScenario(await baseOf('guard'))
})

test('校速按语音分析档案的标量语言字段提交中文提示', async () => {
  await paceLanguageScenario(await baseOf('pace-language'))
})

test('已上传对标视频按实际时长分段，换片重规划，损坏不覆稿且不发校速单', async (t) => {
  const local = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '对标时长',
    models: true,
    partSizeBytes: 1048576,
  })
  t.after(() => local.stop())
  const base = await segmentationBase(createTestFlowContext(local), local.modelsSimulator!, 'duration')
  const script = '甲乙丙丁戊己庚辛壬癸。'.repeat(5)
  const draft = taskOf(await createSegTask(base, legacyLongBody({ script, speed: 5 })), 201)
  const upload = (bytes: Buffer) => uploadBenchmark(base.ctx, base.group, base.project.id, draft.id, bytes)
  const clip = (seconds: number) => syntheticClip({ color: 'red', seconds, width: 160, height: 240 })
  const save = (duration_source: string, expectedVersion: number, expected_seconds: number | null = null) =>
    updateTaskOf(base, draft.id, {
      name: draft.name,
      scene: draft.scene,
      script,
      speed: draft.speed,
      budget: draft.budget,
      duration_source,
      expectedVersion,
      expected_seconds,
    })
  await upload(clip(11))
  const auto = taskOf(await save('auto', draft.version), 200)
  assert.equal(auto.timing?.total_seconds, 11)
  const planned = taskOf(await save('benchmark', auto.version), 200)
  assert.equal(planned.timing?.total_seconds, 11)
  assert.match(planned.timing!.source, /按对标视频时长/u)
  assert.equal(planned.expected_seconds, null)
  await upload(clip(10))
  const again = taskOf(await planTask(base, draft.id, { expectedVersion: planned.version }), 200)
  assert.equal(again.timing?.total_seconds, 10)
  await upload(Buffer.from('invalid synthetic mp4'))
  assertJmError(
    await planTask(base, draft.id, { expectedVersion: again.version }),
    base.group,
    422,
    'JM_PLAN_FAILED',
  )
  assert.deepEqual(taskOf(await getTaskOf(base, draft.id), 200), again)
  const voice = await applyReadyLibrary(base, draft.id, 91)
  const apply = () => calibrateTask(base, draft.id, { expectedVersion: voice.version })
  assertJmError(await apply(), base.group, 422, 'JM_PLAN_FAILED')
  assert.equal(local.modelsSimulator!.requests.filter((r) => r.method === 'POST').length, 0)
  await upload(clip(12))
  const calibrated = calibrateOf(await apply()).task
  assert.equal(calibrated.speed, 4.55)
  assert.equal(calibrated.timing?.total_seconds, 12)
  assert.match(calibrated.timing!.source, /按对标视频时长/u)
  const manual = taskOf(await save('benchmark', calibrated.version, 11), 200)
  assert.equal(manual.timing?.total_seconds, 11)
  assert.match(manual.timing!.source, /按指定总时长/u)
  assert.deepEqual(
    local.modelsSimulator!.requests.filter((r) => r.method === 'POST').map((r) => r.path),
    ['/v1/speech/analyses'],
  )
})

for (const kind of ['narration', 'tour'] as const) {
  for (const operation of ['plan', 'pace']) {
    test(`JM-005 ${kind} ${operation} 同段数重切拒绝串词并保留旧稿`, async () => {
      const base = await baseOf(`carry-${kind}-${operation}`)
      const segments = [SCRIPT_LONG.slice(0, 110), SCRIPT_LONG.slice(110)].map((text) => ({
        text,
        duration: 20,
      }))
      const created = taskOf(await createSegTask(base, legacyLongBody({ kind, segments })), 201)
      let task = created
      if (operation === 'pace') {
        const library = await createReadyLibrary(base.ctx, base.group, { purpose: kind, seed: 78 })
        task = taskOf(
          await applyLibrary(base.ctx, base.group, base.project.id, created.id, { libraryId: library.id }),
          200,
        )
      }
      const { id, name, scene, script, speed, budget } = task
      const edited = taskOf(
        await updateTaskOf(base, id, {
          name,
          scene,
          script,
          speed,
          budget,
          expectedVersion: task.version,
          prompt_edits: [{ index: 1, text: '原镜头' }],
        }),
        200,
      )
      assert.equal(edited.segments.length, 2)
      assert.equal(edited.segments[0]?.prompt, '原镜头')
      const apply = operation === 'pace' ? calibrateTask : planTask
      assertJmError(
        await apply(base, id, { expectedVersion: edited.version }),
        base.group,
        422,
        'JM_SEGMENTS_INVALID',
      )
      const current = taskOf(await getTaskOf(base, id), 200)
      assert.equal(current.speed, speed)
      assert.deepEqual(current.segments, edited.segments)
    })
  }
}
