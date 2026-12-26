import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { tourBase } from './support/jm-010-generation-api-checks.mts'
import { TOUR_SEGMENTS, saveTour, tourRows } from './support/jm-007-tour-http-flow.mts'
import { taskOf, updateTask } from './support/jm-http-flow.mts'
import { checkRequest } from './support/qa-jmscenes-request.mts'
import { cutPrompt, one, two, longer, unevenCut } from './support/qa-jmscenes-cut.mts'

for (const [text, expected] of [
  [one + two, cutPrompt],
  [longer, unevenCut],
] as const) {
  test('JM-007/010 生产区硬切检验区，逐镜时间轴百分秒取偶 ' + text, async (t) => {
    const env = await startApiHttpTestEnvironment({
      batch: 'jm',
      label: '带看切镜',
      media: true,
      models: true,
    })
    t.after(() => env.stop())
    const base = await tourBase(env, 'scene-cut')
    const { ctx, group, task, project } = base
    const segments = [{ text, duration: 21 }, ...TOUR_SEGMENTS.slice(1)]
    base.task = taskOf(
      await updateTask(ctx, group, project, task.id, {
        name: task.name,
        scene: task.scene,
        budget: task.budget,
        speed: task.speed,
        expectedVersion: task.version,
        segments,
        script: segments.map((r) => r.text).join(''),
      }),
      200,
    )
    const plan = tourRows()
    plan[0] = { ...plan[0], cut_policy: 'reframe', shot_end_area: 'inspection' }
    const saved = await saveTour({ ...base, simulator: base.models }, task.id, {
      expectedVersion: base.task.version,
      plan,
    })
    assert.equal(saved.status, 200)
    await checkRequest(base, expected(task.id, task.round_key), 21)
  })
}
