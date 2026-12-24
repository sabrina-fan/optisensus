import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import {
  createTask,
  defaultAuthorization,
  fetchGrant,
  grantOf,
  issueLibraryGrant,
  issueTaskGrant,
  personBytes,
  setDefaultLibrary,
  taskBody,
  taskOf,
  voiceBytes,
} from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import { assertTaskMediaCopy, assertTemplateFields, type TemplateFields } from './jm-http-apply-scenarios.mts'
import type { JmLibraryView, JmTaskView } from './jm-http-types.mts'

type DefaultState = {
  ctx: PermissionContext
  group: SyntheticGroup
  projectId: string
  platform: AssetsPlatformStub
}

const baseSegments = [{ index: 0, text: '默认段', file: null }]

function expectedOf(name: string, overrides: Partial<TemplateFields> = {}): TemplateFields {
  return {
    name,
    kind: 'narration',
    script: '保留默认文案',
    speed: 4.1,
    budget: 250,
    spent: 0,
    segments: baseSegments,
    ...overrides,
  }
}

function bodyFrom(expected: TemplateFields): Record<string, unknown> {
  return taskBody({
    name: expected.name,
    kind: expected.kind,
    script: expected.script,
    speed: expected.speed,
    budget: expected.budget,
    segments: expected.segments,
    ...(expected.spent === 0 ? {} : { spent: expected.spent }),
  })
}

async function setDefaultOk(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string | null,
): Promise<void> {
  const response = await setDefaultLibrary(ctx, group, { libraryId })
  assert.equal(response.status, 200, response.text)
  assert.deepEqual(response.body, { status: 'ok', defaultLibraryId: libraryId })
}

async function assertAutoApplied(
  state: DefaultState,
  library: JmLibraryView,
  expected: TemplateFields,
  bytes: { person: Buffer; voice: Buffer },
): Promise<void> {
  const task = taskOf(await createTask(state.ctx, state.group, state.projectId, bodyFrom(expected)), 201)
  assertTemplateFields(task, expected)
  assert.equal(task.version, 2)
  assert.equal(task.libraryId, library.id)
  assert.equal(task.libraryName, library.name)
  assert.match(task.materialRevision ?? '', /^[0-9a-f]{16}$/u)
  assertTaskMediaCopy(task.media.person, {
    role: 'person',
    fileName: '人物参考.mp4',
    contentType: 'video/mp4',
    bytes: bytes.person,
    library,
    revision: library.assetRevision,
  })
  assertTaskMediaCopy(task.media.voice, {
    role: 'voice',
    fileName: '音色参考.mp3',
    contentType: 'audio/mpeg',
    bytes: bytes.voice,
    library,
    revision: library.assetRevision,
  })
  await assertAutoAppliedGrants(state, task, library, bytes)
}

async function assertAutoAppliedGrants(
  state: DefaultState,
  task: JmTaskView,
  library: JmLibraryView,
  bytes: { person: Buffer; voice: Buffer },
): Promise<void> {
  const libPerson = grantOf(await issueLibraryGrant(state.ctx, state.group, library.id, 'person'))
  const libVoice = grantOf(await issueLibraryGrant(state.ctx, state.group, library.id, 'voice'))
  const taskPerson = grantOf(
    await issueTaskGrant(state.ctx, state.group, {
      project: state.projectId,
      taskId: task.id,
      role: 'person',
    }),
  )
  const taskVoice = grantOf(
    await issueTaskGrant(
      state.ctx,
      state.group,
      { project: state.projectId, taskId: task.id, role: 'voice' },
      { purpose: 'transfer' },
    ),
  )
  assert.equal(taskPerson.versionId, libPerson.versionId)
  assert.equal(taskVoice.versionId, libVoice.versionId)
  assert.equal(taskVoice.purpose, 'transfer')
  assert.deepEqual((await fetchGrant(taskPerson)).bytes, bytes.person)
  assert.deepEqual((await fetchGrant(taskVoice)).bytes, bytes.voice)
  assert.equal(state.platform.isHeld(libPerson.versionId, `jm-task:${task.id}:person`), true)
  assert.equal(state.platform.isHeld(libVoice.versionId, `jm-task:${task.id}:voice`), true)
}

async function createSkippedTask(state: DefaultState, expected: TemplateFields): Promise<JmTaskView> {
  const task = taskOf(await createTask(state.ctx, state.group, state.projectId, bodyFrom(expected)), 201)
  assertTemplateFields(task, expected)
  assert.equal(task.version, 1)
  assert.equal(task.libraryId, null)
  assert.equal(task.libraryName, null)
  assert.equal(task.materialRevision, null)
  assert.deepEqual(task.media, { person: null, voice: null })
  const prefix = `jm-task:${task.id}:`
  assert.ok(!state.platform.holdEvents.some((event) => event.holderId.startsWith(prefix)))
  return task
}

async function assertExpiredAndExternalSkips(state: DefaultState): Promise<void> {
  const { ctx, group } = state
  const expiredLib = await createReadyLibrary(ctx, group, {
    name: '默认过期素材',
    seed: 33,
    authorization: defaultAuthorization({ validUntil: '2020-01-01T00:00:00.000Z' }),
  })
  await setDefaultOk(ctx, group, expiredLib.id)
  await createSkippedTask(state, expectedOf('默认过期跳过'))
  const noExtLib = await createReadyLibrary(ctx, group, {
    name: '默认禁止外发素材',
    seed: 34,
    authorization: defaultAuthorization({ externalTransmission: false }),
  })
  await setDefaultOk(ctx, group, noExtLib.id)
  await createSkippedTask(state, expectedOf('默认禁止外发跳过'))
}

async function assertLockedSkips(state: DefaultState, libraryId: string): Promise<void> {
  const { ctx, group } = state
  await setDefaultOk(ctx, group, libraryId)
  const spentExpected = expectedOf('已有花费跳过', { spent: 5 })
  await createSkippedTask(state, spentExpected)
  const fileSegments = [{ index: 0, text: '已生成', file: 'seg-1.mp4' }]
  await createSkippedTask(state, expectedOf('已有分段文件跳过', { segments: fileSegments }))
}

async function assertAllowedProjectSkips(state: DefaultState, secondaryProjectId: string): Promise<void> {
  const { ctx, group } = state
  const scopedLib = await createReadyLibrary(ctx, group, {
    name: '默认限定项目素材',
    seed: 35,
    authorization: defaultAuthorization({ allowedProjects: [secondaryProjectId] }),
  })
  await setDefaultOk(ctx, group, scopedLib.id)
  await createSkippedTask(state, expectedOf('默认授权不含当前项目跳过'))
  const included: DefaultState = { ...state, projectId: secondaryProjectId }
  await assertAutoApplied(included, scopedLib, expectedOf('默认授权含当前项目套用'), {
    person: personBytes(35),
    voice: voiceBytes(35),
  })
  await setDefaultOk(ctx, group, null)
  await createSkippedTask(state, expectedOf('清空默认后跳过'))
}

export async function runDefaultAutoApplyScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-default-apply', 'jm')
  const project = await createNamedProject(ctx, group, '默认套用项目')
  const secondary = await createNamedProject(ctx, group, '默认授权乙项目')
  const state: DefaultState = { ctx, group, projectId: project.id, platform }
  const defaultLib = await createReadyLibrary(ctx, group, { name: '默认模板', seed: 31 })
  await setDefaultOk(ctx, group, defaultLib.id)
  await assertAutoApplied(state, defaultLib, expectedOf('默认套用任务'), {
    person: personBytes(31),
    voice: voiceBytes(31),
  })
  const tourLib = await createReadyLibrary(ctx, group, { name: '默认巡览素材', purpose: 'tour', seed: 32 })
  await setDefaultOk(ctx, group, tourLib.id)
  await createSkippedTask(state, expectedOf('默认用途不匹配跳过'))
  await assertExpiredAndExternalSkips(state)
  await assertLockedSkips(state, defaultLib.id)
  await assertAllowedProjectSkips(state, secondary.id)
}
