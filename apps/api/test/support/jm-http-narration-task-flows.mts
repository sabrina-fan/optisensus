import assert from 'node:assert/strict'
import {
  applyLibrary,
  assertJmError,
  createTask,
  deleteLibrary,
  generateOf,
  generateTask,
  getTask,
  listTasks,
  libraryOf,
  restoreLibrary,
  taskBody,
  taskOf,
  tasksOf,
  updateTask,
} from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import {
  assertCreatedTask,
  taskCreateBody,
  updateBody,
  type NarrationBase,
} from './jm-http-narration-fixtures.mts'
import type { JmLibraryView, JmTaskSummaryView, JmTaskView } from './jm-http-types.mts'

export async function createDraftTask(base: NarrationBase): Promise<JmTaskView> {
  const { ctx, group, project } = base
  const created = await createTask(ctx, group, project.id, taskCreateBody())
  const task = taskOf(created, 201)
  assertCreatedTask(task)
  assertJmError(
    await createTask(ctx, group, project.id, taskCreateBody({ modelParameters: {} })),
    group,
    400,
    'JM_MODEL_PARAMETERS_INVALID',
  )
  assertJmError(
    await createTask(ctx, group, project.id, taskCreateBody({ modelProfileKey: 'missing-model' })),
    group,
    404,
    'JM_MODEL_NOT_FOUND',
  )
  assertJmError(
    await createTask(ctx, group, project.id, taskCreateBody({ ownerNamespace: 'ns_forged' })),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  const withoutModel = taskOf(
    await createTask(ctx, group, project.id, taskBody({ scene: '', modelProfileKey: null })),
    201,
  )
  assert.equal(withoutModel.modelProfileKey, null)
  assert.equal(withoutModel.modelConfigVersion, null)
  assert.deepEqual(withoutModel.modelParameters, {})
  return task
}

export async function editTaskAndConflicts(base: NarrationBase, task: JmTaskView): Promise<JmTaskView> {
  const { ctx, group, project } = base
  const updated = taskOf(await updateTask(ctx, group, project.id, task.id, updateBody()), 200)
  assert.equal(updated.version, 2)
  assert.equal(updated.name, '更新后的口播任务')
  assert.equal(updated.script, '更新后的合成文案')
  assert.equal(updated.scene, '更新后的合成场景')
  assert.equal(updated.speed, 5)
  assert.equal(updated.budget, 600)
  assert.equal(updated.modelProfileKey, 'video-backup')
  assert.equal(updated.modelConfigVersion, 1)
  assert.deepEqual(updated.modelParameters, { quality: 'high' })
  assertJmError(
    await updateTask(ctx, group, project.id, task.id, updateBody({ expectedVersion: 1 })),
    group,
    409,
    'JM_TASK_CONFLICT',
  )
  const preserved = taskOf(
    await updateTask(ctx, group, project.id, task.id, {
      name: '只改文案',
      script: '保留模型参数',
      scene: '保留场景',
      speed: 4.5,
      budget: 500,
      expectedVersion: 2,
    }),
    200,
  )
  assert.equal(preserved.version, 3)
  assert.equal(preserved.modelProfileKey, 'video-backup')
  assert.deepEqual(preserved.modelParameters, { quality: 'high' })
  return preserved
}

export async function reselectModel(base: NarrationBase, task: JmTaskView): Promise<JmTaskView> {
  const { ctx, group, project } = base
  const cleared = taskOf(
    await updateTask(ctx, group, project.id, task.id, {
      ...updateBody({ expectedVersion: task.version }),
      modelProfileKey: null,
      modelParameters: {},
    }),
    200,
  )
  assert.equal(cleared.version, task.version + 1)
  assert.equal(cleared.modelProfileKey, null)
  assert.deepEqual(cleared.modelParameters, {})
  const reselected = taskOf(
    await updateTask(ctx, group, project.id, task.id, {
      ...updateBody({ expectedVersion: cleared.version, scene: '重新选择的场景' }),
      modelProfileKey: 'video-primary',
      modelParameters: { prompt: '重新选择模型' },
    }),
    200,
  )
  assert.equal(reselected.version, cleared.version + 1)
  assert.equal(reselected.modelProfileKey, 'video-primary')
  assert.equal(reselected.modelConfigVersion, 1)
  assert.deepEqual(reselected.modelParameters, {
    prompt: '重新选择模型',
    duration: 10,
    ratio: '720p',
    muted: false,
  })
  assertJmError(
    await updateTask(ctx, group, project.id, task.id, {
      ...updateBody({ expectedVersion: reselected.version }),
      userId: 'u',
    }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  return reselected
}

function assertTaskSummary(summary: JmTaskSummaryView, expected: JmTaskView): void {
  assert.equal(summary.id, expected.id)
  assert.equal(summary.version, expected.version)
  assert.equal(summary.scriptLength, expected.script.length)
  assert.equal(summary.sceneLength, expected.scene.length)
  assert.equal(summary.modelProfileKey, expected.modelProfileKey)
  assert.equal(summary.modelConfigVersion, expected.modelConfigVersion)
  assert.deepEqual(summary.media, { person: false, voice: false })
  assert.ok(!('script' in summary))
  assert.ok(!('segments' in summary))
  assert.ok(!('modelParameters' in summary))
}

export async function verifyListAndReopen(base: NarrationBase, task: JmTaskView): Promise<void> {
  const { ctx, group, project } = base
  const summaries = tasksOf(await listTasks(ctx, group, project.id))
  const summary = summaries.find((entry) => entry.id === task.id)
  assert.ok(summary)
  assertTaskSummary(summary, task)
  const reopened = taskOf(await getTask(ctx, group, project.id, task.id), 200)
  assert.equal(reopened.version, task.version)
  assert.equal(reopened.name, task.name)
  assert.equal(reopened.script, task.script)
  assert.equal(reopened.scene, task.scene)
  assert.equal(reopened.speed, task.speed)
  assert.equal(reopened.budget, task.budget)
  assert.equal(reopened.modelProfileKey, task.modelProfileKey)
  assert.deepEqual(reopened.modelParameters, task.modelParameters)
}

export async function verifyMaterialAndGenerate(
  base: NarrationBase,
  task: JmTaskView,
): Promise<{ task: JmTaskView; library: JmLibraryView }> {
  const { ctx, group, project, simulator } = base
  assertJmError(
    await generateTask(ctx, group, project.id, task.id, { expectedVersion: task.version }),
    group,
    409,
    'JM_MATERIAL_REQUIRED',
  )
  const library = await createReadyLibrary(ctx, group, { name: '口播授权素材', seed: 61 })
  const applied = taskOf(await applyLibrary(ctx, group, project.id, task.id, { libraryId: library.id }), 200)
  assert.equal(applied.version, task.version + 1)
  assert.equal(applied.libraryId, library.id)
  assert.equal(applied.script, task.script)
  assert.equal(applied.scene, task.scene)
  assert.deepEqual(applied.modelParameters, task.modelParameters)
  assertJmError(
    await generateTask(ctx, group, project.id, task.id, { expectedVersion: task.version }),
    group,
    409,
    'JM_TASK_CONFLICT',
  )
  const ready = generateOf(
    await generateTask(ctx, group, project.id, task.id, {
      expectedVersion: applied.version,
    }),
  )
  assert.equal(ready.task.version, applied.version)
  assert.equal(ready.model.profileKey, 'video-primary')
  assert.equal(ready.model.configVersion, 1)
  assert.equal(simulator.operations.length, 0)
  return { task: applied, library }
}

async function assertGenerateRefused(
  base: NarrationBase,
  taskId: string,
  version: number,
  status: number,
  code: string,
): Promise<void> {
  const { ctx, group, project } = base
  assertJmError(
    await generateTask(ctx, group, project.id, taskId, { expectedVersion: version }),
    group,
    status,
    code,
  )
  const unchanged = taskOf(await getTask(ctx, group, project.id, taskId), 200)
  assert.equal(unchanged.version, version)
}

export async function verifyModelStateRefusals(base: NarrationBase, task: JmTaskView): Promise<JmTaskView> {
  const { ctx, group, project, simulator } = base
  const namespace = group.namespace
  simulator.setAuthorization(namespace, 'video-primary', 'revoked', null)
  await assertGenerateRefused(base, task.id, task.version, 403, 'JM_AUTHORIZATION_REVOKED')
  simulator.setAuthorization(namespace, 'video-primary', 'active', null)
  simulator.setProfileEnabled(namespace, 'video-primary', false)
  await assertGenerateRefused(base, task.id, task.version, 403, 'JM_MODEL_DISABLED')
  simulator.setProfileEnabled(namespace, 'video-primary', true)
  simulator.setAuthorization(namespace, 'video-primary', 'active', '2020-01-01T00:00:00.000Z')
  await assertGenerateRefused(base, task.id, task.version, 403, 'JM_AUTHORIZATION_EXPIRED')
  simulator.setAuthorization(namespace, 'video-primary', 'active', null)
  simulator.publish(namespace, 'video-primary', { modelId: 'synthetic-video-v1b' })
  await assertGenerateRefused(base, task.id, task.version, 409, 'JM_MODEL_CONFIG_CHANGED')
  const updated = taskOf(
    await updateTask(ctx, group, project.id, task.id, {
      ...updateBody({ expectedVersion: task.version }),
      modelProfileKey: 'video-primary',
      modelParameters: { prompt: '配置更新后重存' },
    }),
    200,
  )
  assert.equal(updated.version, task.version + 1)
  assert.equal(updated.modelConfigVersion, 2)
  const ready = generateOf(
    await generateTask(ctx, group, project.id, task.id, { expectedVersion: updated.version }),
  )
  assert.equal(ready.model.configVersion, 2)
  return updated
}

export async function verifyLibraryAvailability(
  base: NarrationBase,
  task: JmTaskView,
  library: JmLibraryView,
): Promise<void> {
  const { ctx, group, project } = base
  const deleted = await deleteLibrary(ctx, group, library.id, { confirmed: true })
  assert.equal(deleted.status, 200)
  await assertGenerateRefused(base, task.id, task.version, 409, 'JM_MATERIAL_UNAVAILABLE')
  const restored = await restoreLibrary(ctx, group, library.id)
  assert.equal(libraryOf(restored).id, library.id)
  generateOf(await generateTask(ctx, group, project.id, task.id, { expectedVersion: task.version }))
}

export async function verifyOtherDrafts(base: NarrationBase): Promise<void> {
  const { ctx, group, project } = base
  const noScript = taskOf(await createTask(ctx, group, project.id, taskCreateBody({ script: '' })), 201)
  await assertGenerateRefused(base, noScript.id, 1, 409, 'JM_SCRIPT_REQUIRED')
  const noModel = taskOf(await createTask(ctx, group, project.id, taskBody({ modelProfileKey: null })), 201)
  const library = await createReadyLibrary(ctx, group, { name: '无模型草稿素材', seed: 62 })
  const applied = taskOf(
    await applyLibrary(ctx, group, project.id, noModel.id, { libraryId: library.id }),
    200,
  )
  await assertGenerateRefused(base, applied.id, applied.version, 409, 'JM_MODEL_REQUIRED')
  const reopened = taskOf(await getTask(ctx, group, project.id, applied.id), 200)
  assert.equal(reopened.script, '合成口播文案')
}
