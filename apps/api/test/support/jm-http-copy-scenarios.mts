import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { sha256Hex } from './assets-http-flow.mts'
import {
  applyLibrary,
  assertJmError,
  createTask,
  deleteLibrary,
  fetchGrant,
  getTask,
  grantOf,
  issueLibraryGrant,
  issueTaskGrant,
  libraryOf,
  listLibraries,
  listOf,
  listTrash,
  personBytes,
  restoreLibrary,
  setDefaultLibrary,
  taskBody,
  taskOf,
  trashOf,
  uploadMedia,
  voiceBytes,
} from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import { assertTemplateFields, type TemplateFields } from './jm-http-apply-scenarios.mts'
import type { JmTaskView } from './jm-http-types.mts'

type CopyScenario = {
  ctx: PermissionContext
  group: SyntheticGroup
  projectId: string
  platform: AssetsPlatformStub
  libraryId: string
  person: Buffer
  voice1: Buffer
  voice2: Buffer
}

const isolationSegments = [{ index: 0, text: '隔离保留分段', file: null, nested: { keep: true } }]

function templateBody(name: string): Record<string, unknown> {
  return taskBody({
    name,
    kind: 'narration',
    script: '隔离保留文案',
    speed: 4.2,
    budget: 300,
    segments: isolationSegments,
  })
}

function templateExpected(name: string): TemplateFields {
  return {
    name,
    kind: 'narration',
    script: '隔离保留文案',
    speed: 4.2,
    budget: 300,
    spent: 0,
    segments: isolationSegments,
  }
}

async function createAutoAppliedTask(state: CopyScenario, name: string): Promise<JmTaskView> {
  const task = taskOf(await createTask(state.ctx, state.group, state.projectId, templateBody(name)), 201)
  assertTemplateFields(task, templateExpected(name))
  assert.equal(task.version, 2)
  assert.equal(task.libraryId, state.libraryId)
  assert.equal(task.libraryName, '原版素材')
  assertTaskMedia(task, state)
  return task
}

function assertTaskMedia(task: JmTaskView, state: CopyScenario): void {
  const { person, voice } = task.media
  assert.ok(person && voice)
  assert.equal(person.role, 'person')
  assert.equal(person.fileName, '人物参考.mp4')
  assert.equal(person.byteSize, state.person.length)
  assert.equal(person.sha256, sha256Hex(state.person))
  assert.equal(person.sourceLibraryRevision, 2)
  assert.equal(voice.role, 'voice')
  assert.equal(voice.fileName, '音色参考.mp3')
  assert.equal(voice.sha256, sha256Hex(state.voice1))
  assert.equal(voice.byteSize, state.voice1.length)
  assert.equal(voice.sourceLibraryRevision, 2)
}

async function assertInitialCopies(state: CopyScenario, task: JmTaskView): Promise<void> {
  const { ctx, group, projectId, platform, libraryId, person, voice1 } = state
  const libPerson = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'person'))
  const libVoice = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'voice'))
  const taskPerson = grantOf(
    await issueTaskGrant(ctx, group, { project: projectId, taskId: task.id, role: 'person' }),
  )
  const taskVoice = grantOf(
    await issueTaskGrant(ctx, group, { project: projectId, taskId: task.id, role: 'voice' }),
  )
  assert.equal(taskPerson.versionId, libPerson.versionId)
  assert.equal(taskVoice.versionId, libVoice.versionId)
  assert.deepEqual((await fetchGrant(taskPerson)).bytes, person)
  assert.deepEqual((await fetchGrant(taskVoice)).bytes, voice1)
  const ranged = await fetchGrant(taskVoice, 'bytes=0-9')
  assert.equal(ranged.status, 206)
  assert.deepEqual(ranged.bytes, voice1.subarray(0, 10))
  assert.equal(platform.isHeld(libPerson.versionId, `jm-task:${task.id}:person`), true)
  assert.equal(platform.isHeld(libVoice.versionId, `jm-task:${task.id}:voice`), true)
}

async function replaceLibraryVoice(state: CopyScenario): Promise<void> {
  const { ctx, group, libraryId, voice2, person } = state
  const uploaded = await uploadMedia(ctx, group, libraryId, {
    role: 'voice',
    fileName: '新版音色.flac',
    contentType: 'audio/flac',
    bytes: voice2,
  })
  assert.equal(uploaded.library.assetRevision, 3)
  assert.equal(uploaded.library.ready, true)
  assert.equal(uploaded.library.media.voice?.fileName, '音色参考.flac')
  assert.equal(uploaded.library.media.voice?.sha256, sha256Hex(voice2))
  assert.equal(uploaded.library.media.person?.sha256, sha256Hex(person))
}

async function assertAfterReplace(state: CopyScenario, task: JmTaskView): Promise<void> {
  const { ctx, group, projectId, platform, libraryId, person, voice1, voice2 } = state
  const reloaded = taskOf(await getTask(ctx, group, projectId, task.id), 200)
  assertTemplateFields(reloaded, templateExpected('副本任务'))
  assert.equal(reloaded.media.voice?.sha256, sha256Hex(voice1))
  assert.equal(reloaded.media.person?.sha256, sha256Hex(person))
  assert.equal(reloaded.media.voice?.sourceLibraryRevision, 2)
  assert.equal(reloaded.media.person?.sourceLibraryRevision, 2)
  const taskVoice = grantOf(
    await issueTaskGrant(ctx, group, { project: projectId, taskId: task.id, role: 'voice' }),
  )
  assert.deepEqual((await fetchGrant(taskVoice)).bytes, voice1)
  const libVoice = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'voice'))
  assert.notEqual(libVoice.versionId, taskVoice.versionId)
  assert.deepEqual((await fetchGrant(libVoice)).bytes, voice2)
  const taskHolder = `jm-task:${task.id}:voice`
  const libraryHolder = `jm-library:${libraryId}:voice`
  assert.equal(platform.isHeld(taskVoice.versionId, taskHolder), true)
  assert.equal(platform.isHeld(taskVoice.versionId, libraryHolder), false)
  assert.equal(platform.isHeld(libVoice.versionId, libraryHolder), true)
  assert.equal(platform.isHeld(libVoice.versionId, taskHolder), false)
}

async function deleteAndCheckCopies(state: CopyScenario, task: JmTaskView): Promise<JmTaskView> {
  const { ctx, group, projectId, platform, libraryId, person, voice1 } = state
  const latestVoice = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'voice'))
  const libraryHolder = `jm-library:${libraryId}:voice`
  assert.equal(platform.isHeld(latestVoice.versionId, libraryHolder), true)
  const deleted = await deleteLibrary(ctx, group, libraryId, { confirmed: true })
  assert.equal(deleted.status, 200, deleted.text)
  const active = listOf(await listLibraries(ctx, group))
  assert.equal(active.defaultLibraryId, null)
  assert.deepEqual(active.libraries, [])
  assert.deepEqual(
    trashOf(await listTrash(ctx, group)).map((entry) => entry.id),
    [libraryId],
  )
  assert.equal(platform.isHeld(latestVoice.versionId, libraryHolder), true)
  const reloaded = taskOf(await getTask(ctx, group, projectId, task.id), 200)
  assertTemplateFields(reloaded, templateExpected('副本任务'))
  assert.equal(reloaded.libraryId, libraryId)
  assert.equal(reloaded.media.voice?.sha256, sha256Hex(voice1))
  const preview = grantOf(
    await issueTaskGrant(ctx, group, { project: projectId, taskId: task.id, role: 'voice' }),
  )
  const transfer = grantOf(
    await issueTaskGrant(
      ctx,
      group,
      { project: projectId, taskId: task.id, role: 'voice' },
      { purpose: 'transfer' },
    ),
  )
  assert.equal(transfer.purpose, 'transfer')
  assert.equal(transfer.versionId, preview.versionId)
  assert.deepEqual((await fetchGrant(preview)).bytes, voice1)
  assert.deepEqual((await fetchGrant(transfer)).bytes, voice1)
  const personGrant = grantOf(
    await issueTaskGrant(ctx, group, { project: projectId, taskId: task.id, role: 'person' }),
  )
  assert.deepEqual((await fetchGrant(personGrant)).bytes, person)
  const during = taskOf(await createTask(ctx, group, projectId, templateBody('删除期间任务')), 201)
  assertTemplateFields(during, templateExpected('删除期间任务'))
  assert.equal(during.version, 1)
  assert.equal(during.libraryId, null)
  assert.deepEqual(during.media, { person: null, voice: null })
  assertJmError(
    await applyLibrary(ctx, group, projectId, during.id, { libraryId }),
    group,
    409,
    'JM_LIBRARY_DELETED',
  )
  const stillEmpty = taskOf(await getTask(ctx, group, projectId, during.id), 200)
  assert.equal(stillEmpty.version, 1)
  assert.deepEqual(stillEmpty.media, { person: null, voice: null })
  return during
}

async function assertRestoredNewReference(
  state: CopyScenario,
  task1: JmTaskView,
  during: JmTaskView,
): Promise<JmTaskView> {
  const { ctx, group, projectId, platform, libraryId, person, voice1, voice2 } = state
  const restored = libraryOf(await restoreLibrary(ctx, group, libraryId), 200)
  assert.equal(restored.ready, true)
  assert.equal(restored.assetRevision, 3)
  assert.equal(restored.media.voice?.sha256, sha256Hex(voice2))
  assert.equal(listOf(await listLibraries(ctx, group)).defaultLibraryId, null)
  assert.equal(taskOf(await getTask(ctx, group, projectId, during.id), 200).version, 1)
  const fresh = taskOf(await createTask(ctx, group, projectId, templateBody('恢复后任务')), 201)
  assert.equal(fresh.version, 1)
  assert.equal(fresh.libraryId, null)
  assert.deepEqual(fresh.media, { person: null, voice: null })
  const applied = taskOf(await applyLibrary(ctx, group, projectId, fresh.id, { libraryId }), 200)
  assertTemplateFields(applied, templateExpected('恢复后任务'))
  assert.equal(applied.version, 2)
  assert.equal(applied.libraryId, libraryId)
  assert.equal(applied.media.voice?.sha256, sha256Hex(voice2))
  assert.equal(applied.media.person?.sha256, sha256Hex(person))
  assert.equal(applied.media.voice?.sourceLibraryRevision, 3)
  const libVoice = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'voice'))
  const freshVoice = grantOf(
    await issueTaskGrant(ctx, group, { project: projectId, taskId: fresh.id, role: 'voice' }),
  )
  assert.equal(freshVoice.versionId, libVoice.versionId)
  assert.deepEqual((await fetchGrant(freshVoice)).bytes, voice2)
  assert.equal(platform.isHeld(libVoice.versionId, `jm-task:${fresh.id}:voice`), true)
  const oldCopy = grantOf(
    await issueTaskGrant(ctx, group, { project: projectId, taskId: task1.id, role: 'voice' }),
  )
  assert.notEqual(oldCopy.versionId, libVoice.versionId)
  assert.deepEqual((await fetchGrant(oldCopy)).bytes, voice1)
  const oldTask = taskOf(await getTask(ctx, group, projectId, task1.id), 200)
  assert.equal(oldTask.media.voice?.sha256, sha256Hex(voice1))
  return applied
}

async function reapplyTask1(state: CopyScenario, task1: JmTaskView): Promise<void> {
  const { ctx, group, projectId, platform, libraryId, person, voice2 } = state
  const oldCopy = grantOf(
    await issueTaskGrant(ctx, group, { project: projectId, taskId: task1.id, role: 'voice' }),
  )
  const oldHolder = `jm-task:${task1.id}:voice`
  const updated = taskOf(await applyLibrary(ctx, group, projectId, task1.id, { libraryId }), 200)
  assertTemplateFields(updated, templateExpected('副本任务'))
  assert.equal(updated.version, 3)
  assert.equal(updated.media.voice?.sha256, sha256Hex(voice2))
  assert.equal(updated.media.person?.sha256, sha256Hex(person))
  assert.equal(updated.media.voice?.sourceLibraryRevision, 3)
  const libVoice = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'voice'))
  const newCopy = grantOf(
    await issueTaskGrant(ctx, group, { project: projectId, taskId: task1.id, role: 'voice' }),
  )
  assert.equal(newCopy.versionId, libVoice.versionId)
  assert.deepEqual((await fetchGrant(newCopy)).bytes, voice2)
  assert.equal(platform.isHeld(oldCopy.versionId, oldHolder), false)
  assert.ok(
    platform.holdEvents.some(
      (event) =>
        event.action === 'release' &&
        event.versionId === oldCopy.versionId &&
        event.holderId === oldHolder &&
        event.outcome === 'released',
    ),
  )
  assert.deepEqual(platform.version(oldCopy.versionId)?.activeHolds, [])
}

export async function runCopyIsolationScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-copy-isolation', 'jm')
  const project = await createNamedProject(ctx, group, '副本隔离项目')
  const person = personBytes(41)
  const voice1 = voiceBytes(41, 22)
  const voice2 = voiceBytes(42, 30)
  const library = await createReadyLibrary(ctx, group, {
    name: '原版素材',
    seed: 41,
    person,
    voice: voice1,
  })
  assert.equal(library.assetRevision, 2)
  const setDefault = await setDefaultLibrary(ctx, group, { libraryId: library.id })
  assert.equal(setDefault.status, 200, setDefault.text)
  const state: CopyScenario = {
    ctx,
    group,
    projectId: project.id,
    platform,
    libraryId: library.id,
    person,
    voice1,
    voice2,
  }
  const task1 = await createAutoAppliedTask(state, '副本任务')
  await assertInitialCopies(state, task1)
  await replaceLibraryVoice(state)
  await assertAfterReplace(state, task1)
  const during = await deleteAndCheckCopies(state, task1)
  await assertRestoredNewReference(state, task1, during)
  await reapplyTask1(state, task1)
}
