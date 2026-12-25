import assert from 'node:assert/strict'
import { sha256Hex } from './assets-http-flow.mts'
import { assertJmError, fetchGrant, issueTaskGrant, jmSend, taskOf } from './jm-http-flow.mts'
import {
  applyLibraryTo,
  createParkTask,
  editPrompt,
  libraryPathOf,
  promptView,
  readTask,
  saveAsTemplate,
  type Jm015Base,
} from './jm-015-flow.mts'
import type { JmTaskView, JmLibraryView } from './jm-http-types.mts'

type TaskBasics = {
  script: string
  speed: number
  budget: number
  segments: Array<{ text: string; duration: number; prompt?: string | undefined }>
}

function basicsOf(task: JmTaskView): TaskBasics {
  return {
    script: task.script,
    speed: task.speed,
    budget: task.budget,
    segments: task.segments.map((segment) => ({
      text: typeof segment.text === 'string' ? segment.text : '',
      duration: typeof segment.duration === 'number' ? segment.duration : 0,
      prompt: typeof segment.prompt === 'string' ? segment.prompt : undefined,
    })),
  }
}

async function promptSnapshot(
  base: Jm015Base,
  taskId: string,
): Promise<{ prompt: string; override: string | null }[]> {
  const response = await promptView(base, taskId)
  assert.equal(response.status, 200, response.text)
  const body = response.body as { segments: { prompt: string; prompt_override: string | null }[] }
  return body.segments.map((segment) => ({
    prompt: segment.prompt,
    override: segment.prompt_override,
  }))
}

async function sourceTaskWithTemplate(base: Jm015Base): Promise<JmTaskView> {
  const initial = await createParkTask(base)
  const applied = await applyLibraryTo(base, initial.id)
  const prompted = taskOf(
    await editPrompt(base, initial.id, {
      expectedVersion: applied.task.version,
      edits: [{ index: 1, text: '公园素材手改提示词' }],
    }),
    200,
  )
  return prompted
}

async function saveTemplate(base: Jm015Base, source: JmTaskView) {
  assertJmError(
    await saveAsTemplate(base, (await createParkTask(base)).id, { name: '缺素材模板' }),
    base.group,
    409,
    'JM_MATERIAL_REQUIRED',
  )
  const before = basicsOf(source)
  const promptsBefore = await promptSnapshot(base, source.id)
  const response = await saveAsTemplate(base, source.id, { name: '公园素材模板' })
  assert.equal(response.status, 200, `保存素材模板响应异常: ${response.text}`)
  const body = response.body as { status: string; library: JmLibraryView; task: JmTaskView }
  assert.equal(body.status, 'ok')
  assert.equal(body.library.name, '公园素材模板')
  assert.equal(body.library.ready, true)
  assert.equal(body.library.media.person?.sha256, source.media.person?.sha256)
  assert.equal(body.library.media.voice?.sha256, source.media.voice?.sha256)
  assert.equal(body.task.libraryId, body.library.id)
  assert.equal(body.task.libraryName, '公园素材模板')
  assert.equal(body.task.version, source.version + 1)
  assert.deepEqual(basicsOf(body.task), before)
  assert.deepEqual(await promptSnapshot(base, source.id), promptsBefore)
  return { library: body.library, task: body.task }
}

async function applyToTarget(
  base: Jm015Base,
  library: JmLibraryView,
  source: JmTaskView,
): Promise<JmTaskView> {
  const target = await createParkTask(base, {
    name: '套用目标',
    script: '这是另一个公园，今天沿湖边行走。',
    scene: '目标场景',
    speed: 4.2,
    budget: 300,
  })
  const beforeTask = await readTask(base, target.id)
  const beforePrompts = await promptSnapshot(base, target.id)
  const response = await jmSend(
    base.ctx,
    base.group,
    'POST',
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/projects/${base.project.id}/jm/tasks/${target.id}/apply-library`,
    { libraryId: library.id },
  )
  const applied = taskOf(response, 200)
  assert.equal(applied.version, beforeTask.version + 1)
  assert.equal(applied.libraryId, library.id)
  assert.equal(applied.libraryName, '公园素材模板')
  assert.equal(applied.media.person?.sha256, source.media.person?.sha256)
  assert.equal(applied.media.voice?.sha256, source.media.voice?.sha256)
  assert.deepEqual(basicsOf(applied), basicsOf(beforeTask))
  assert.deepEqual(await promptSnapshot(base, target.id), beforePrompts)
  return applied
}

async function assertLibraryLifecycle(
  base: Jm015Base,
  library: JmLibraryView,
  source: JmTaskView,
): Promise<void> {
  const target = await createParkTask(base, { name: '后续目标' })
  const deleted = await jmSend(base.ctx, base.group, 'POST', libraryPathOf(base, `/${library.id}/delete`), {
    confirmed: true,
  })
  assert.equal(deleted.status, 200, deleted.text)
  const grantResponse = await issueTaskGrant(
    base.ctx,
    base.group,
    { project: base.project, taskId: source.id, role: 'person' },
    { purpose: 'preview' },
  )
  assert.equal(grantResponse.status, 200, grantResponse.text)
  const grant = (
    grantResponse.body as {
      grant: { url: string; method: 'GET'; expiresAt: string; purpose: 'preview'; versionId: string }
    }
  ).grant
  const fetched = await fetchGrant(grant)
  assert.equal(sha256Hex(fetched.bytes), source.media.person?.sha256)
  const applyPath = `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/projects/${base.project.id}/jm/tasks/${target.id}/apply-library`
  assertJmError(
    await jmSend(base.ctx, base.group, 'POST', applyPath, { libraryId: library.id }),
    base.group,
    409,
    'JM_LIBRARY_DELETED',
  )
  const restored = await jmSend(
    base.ctx,
    base.group,
    'POST',
    libraryPathOf(base, `/${library.id}/restore`),
    {},
  )
  assert.equal(restored.status, 200, restored.text)
  const applied = taskOf(
    await jmSend(base.ctx, base.group, 'POST', applyPath, { libraryId: library.id }),
    200,
  )
  assert.equal(applied.libraryId, library.id)
  assert.equal(applied.media.person?.sha256, source.media.person?.sha256)
}

async function assertLockedRejected(base: Jm015Base, library: JmLibraryView): Promise<void> {
  const locked = await createParkTask(base, { name: '已生成任务', spent: 25 })
  const response = await jmSend(
    base.ctx,
    base.group,
    'POST',
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/projects/${base.project.id}/jm/tasks/${locked.id}/apply-library`,
    { libraryId: library.id },
  )
  assertJmError(response, base.group, 409, 'JM_TASK_LOCKED')
  assert.ok(response.text.includes('重新制作'))
}

export async function runTemplateScenario(base: Jm015Base): Promise<void> {
  const source = await sourceTaskWithTemplate(base)
  const sourceScript = source.script
  const { library, task } = await saveTemplate(base, source)
  await applyToTarget(base, library, task)
  assert.equal((await readTask(base, source.id)).script, sourceScript)
  await assertLibraryLifecycle(base, library, task)
  await assertLockedRejected(base, library)
}
