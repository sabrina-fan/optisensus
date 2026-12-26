import assert from 'node:assert/strict'
import { before, after, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { narrationBase } from './support/jm-010-generation-api-checks.mts'
import { jmSend, jmTaskPath, updateTask, taskOf } from './support/jm-http-flow.mts'
import {
  currentTask,
  extractGeneratedTail,
  seedGeneratedArtifact,
  reviewAndConfirmGenerated,
  overridePrompt,
} from './support/jm-010-generation-fixtures.mts'
import { scenes } from './support/qa-jmscenes-catalog.mts'
import { narration, passenger } from './support/qa-jmscenes-narration.mts'
import { hash, lights, daytime, checkRequest, seedLongProfile } from './support/qa-jmscenes-request.mts'
let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'jm', label: '场景口播', media: true, models: true })
})
after(async () => env?.stop())

async function setup(scene: string, mode?: string, legacy = false) {
  const segments = [{ text: '你好。', duration: 5 }]
  if (legacy) segments.unshift({ text: '开头。', duration: 5 })
  const base = await narrationBase(env, 'word-' + hash(scene + (mode ?? 'default')).slice(0, 9), { segments })
  seedLongProfile(base)
  const { ctx, group, project, task } = base
  base.task = taskOf(
    await updateTask(ctx, group, project, task.id, {
      expectedVersion: task.version,
      name: task.name,
      script: task.script,
      speed: task.speed,
      budget: task.budget,
      scene,
    }),
    200,
  )
  if (mode) {
    const result = await jmSend(
      ctx,
      group,
      'PUT',
      jmTaskPath(group, project.id) + '/' + task.id + '/prompts',
      {
        expectedVersion: base.task.version,
        wardrobe: '白衬衣。',
        shooting_mode: mode,
        edits: [],
      },
    )
    assert.equal(result.status, 200)
  }
  await currentTask(base)
  assert.equal(base.task.shooting_mode, mode ?? 'tripod')
  return base
}
for (const row of scenes) {
  for (const mode of ['tripod', 'selfie']) {
    test('JM-006/010 ' + row.id + ' ' + mode, async () => {
      const base = await setup(row.scene, mode)
      await checkRequest(base, narration(row, mode === 'selfie', lights[daytime(base.task)]!), 5)
    })
  }
  if ('legacy' in row)
    test('JM-006/010 旧副驾续段 ' + row.id, async () => {
      const base = await setup(row.legacy, 'selfie', true)
      await overridePrompt(base, 1, '合成首段')
      const first = await checkRequest(base, '合成首段', 5)
      seedGeneratedArtifact(base, first)
      await reviewAndConfirmGenerated(base, 0, '开头。')
      const tail = await extractGeneratedTail(base, first.artifact!.platformVersionId)
      await checkRequest(base, passenger(row.air), 5, [
        { label: 'tail_frame', digest: tail.cache!.image_sha256 },
      ])
    })
}
test('JM-006/010 空场景默认米色会客室与固定机位', async () => {
  const base = await setup('')
  await checkRequest(base, narration(scenes[1], false, lights[daytime(base.task)]!, true), 5)
})
