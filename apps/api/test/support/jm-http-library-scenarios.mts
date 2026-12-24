import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  applyLibrary,
  assertJmError,
  createLibrary,
  createTask,
  defaultAuthorization,
  deleteLibrary,
  getLibrary,
  issueLibraryGrant,
  libraryBody,
  libraryOf,
  listLibraries,
  listOf,
  listTrash,
  personBytes,
  renameLibrary,
  restoreLibrary,
  sendCreateLibrary,
  setDefaultLibrary,
  startUpload,
  taskBody,
  taskOf,
  trashOf,
  uploadMedia,
  voiceBytes,
} from './jm-http-flow.mts'
import { sha256Hex } from './assets-http-flow.mts'
import type { JmLibraryView } from './jm-http-types.mts'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function expectInvalidCreate(
  ctx: PermissionContext,
  group: SyntheticGroup,
  body: unknown,
): Promise<void> {
  assertJmError(await sendCreateLibrary(ctx, group, body), group, 400, 'INVALID_JM_INPUT')
}

async function assertCreateValidation(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  await expectInvalidCreate(ctx, group, { authorization: defaultAuthorization() })
  await expectInvalidCreate(ctx, group, libraryBody({ purpose: 'unknown' }))
  await expectInvalidCreate(ctx, group, { purpose: 'narration' })
  await expectInvalidCreate(
    ctx,
    group,
    libraryBody({ authorization: defaultAuthorization({ allowedProjects: [] }) }),
  )
  await expectInvalidCreate(
    ctx,
    group,
    libraryBody({ authorization: { allowedProjects: 'all', externalTransmission: true, validUntil: 123 } }),
  )
  await expectInvalidCreate(
    ctx,
    group,
    libraryBody({ authorization: { allowedProjects: 'all', externalTransmission: true, validUntil: 'bad' } }),
  )
  await expectInvalidCreate(
    ctx,
    group,
    libraryBody({ authorization: defaultAuthorization({ allowedProjects: ['prj_missing_scope'] }) }),
  )
  await expectInvalidCreate(ctx, group, { ...libraryBody(), workspaceId: 'ws-forged' })
  await expectInvalidCreate(
    ctx,
    group,
    libraryBody({ authorization: { ...defaultAuthorization(), ownerNamespace: 'ns' } }),
  )
  await expectInvalidCreate(ctx, group, libraryBody({ name: '带\u0007控制符' }))
  await expectInvalidCreate(ctx, group, { ...libraryBody(), name: 12 })
}

async function assertCreateDefaults(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const empty = listOf(await listLibraries(ctx, group))
  assert.deepEqual(empty, { defaultLibraryId: null, libraries: [] })
  const library = await createLibrary(ctx, group)
  assert.match(library.id, /^jml_/u)
  assert.equal(library.name, '新的人物与音色')
  assert.equal(library.purpose, 'narration')
  assert.equal(library.assetRevision, 0)
  assert.equal(library.ready, false)
  assert.deepEqual(library.media, { person: null, voice: null })
  assert.deepEqual(library.authorization, defaultAuthorization())
  assert.ok(!Number.isNaN(Date.parse(library.createdAt)))
  assert.ok(!('workspaceId' in library))
  assert.equal((await createLibrary(ctx, group, libraryBody({ name: '   ' }))).name, '新的人物与音色')
  assert.equal(
    (await createLibrary(ctx, group, libraryBody({ name: '素'.repeat(100) }))).name,
    '素'.repeat(80),
  )
}

async function createScopedLibrary(ctx: PermissionContext, group: SyntheticGroup): Promise<JmLibraryView> {
  const projectA = await createNamedProject(ctx, group, '素材授权项目甲')
  const projectB = await createNamedProject(ctx, group, '素材授权项目乙')
  const scoped = await createLibrary(ctx, group, {
    name: '限定项目素材',
    purpose: 'tour',
    authorization: defaultAuthorization({
      allowedProjects: [projectA.id, projectB.id, projectA.id],
      externalTransmission: false,
      validUntil: '2030-05-06T07:08:09+08:00',
    }),
  })
  assert.equal(scoped.purpose, 'tour')
  assert.deepEqual(scoped.authorization, {
    allowedProjects: [projectA.id, projectB.id],
    externalTransmission: false,
    validUntil: '2030-05-05T23:08:09.000Z',
  })
  return scoped
}

async function assertRenameRules(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
): Promise<void> {
  assert.equal(
    libraryOf(await renameLibrary(ctx, group, libraryId, { name: '  合成素材库  ' })).name,
    '合成素材库',
  )
  assert.equal(
    libraryOf(await renameLibrary(ctx, group, libraryId, { name: '名'.repeat(100) })).name,
    '名'.repeat(80),
  )
  assertJmError(await renameLibrary(ctx, group, libraryId, { name: '   ' }), group, 400, 'JM_NAME_REQUIRED')
  assertJmError(
    await renameLibrary(ctx, group, libraryId, { name: '合法', userId: 'u' }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await renameLibrary(ctx, group, libraryId, { name: '带\u0001控制' }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  assert.equal(libraryOf(await getLibrary(ctx, group, libraryId)).name, '名'.repeat(80))
  assertJmError(await getLibrary(ctx, group, 'jml_missing'), group, 404, 'JM_LIBRARY_NOT_FOUND')
  assertJmError(
    await setDefaultLibrary(ctx, group, { libraryId: 'jml_missing' }),
    group,
    404,
    'JM_LIBRARY_NOT_FOUND',
  )
  assertJmError(await setDefaultLibrary(ctx, group, { libraryId }), group, 409, 'JM_LIBRARY_NOT_READY')
  assertJmError(await setDefaultLibrary(ctx, group, {}), group, 400, 'INVALID_JM_INPUT')
  assertJmError(await setDefaultLibrary(ctx, group, { libraryId: 42 }), group, 400, 'INVALID_JM_INPUT')
}

export async function runLibraryNamingScenario(ctx: PermissionContext): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-lib-naming', 'jm')
  await assertCreateDefaults(ctx, group)
  const scoped = await createScopedLibrary(ctx, group)
  await assertCreateValidation(ctx, group)
  const listed0 = listOf(await listLibraries(ctx, group))
  const target = listed0.libraries.find((entry) => entry.name === '新的人物与音色')
  assert.ok(target)
  await assertRenameRules(ctx, group, target.id)
  const listed = listOf(await listLibraries(ctx, group))
  assert.deepEqual(
    listed.libraries.map((entry) => entry.id).sort(),
    listed0.libraries.map((entry) => entry.id).sort(),
  )
  assert.ok(listed.libraries.some((entry) => entry.id === scoped.id))
  assert.equal(listed.defaultLibraryId, null)
}

async function assertDeletedAccess(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  libraryId: string,
): Promise<void> {
  assertJmError(await getLibrary(ctx, group, libraryId), group, 409, 'JM_LIBRARY_DELETED')
  assertJmError(
    await renameLibrary(ctx, group, libraryId, { name: '改名' }),
    group,
    409,
    'JM_LIBRARY_DELETED',
  )
  assertJmError(
    await startUpload(ctx, group, libraryId, {
      role: 'person',
      fileName: 'a.mp4',
      contentType: 'video/mp4',
      byteSize: 4,
    }),
    group,
    409,
    'JM_LIBRARY_DELETED',
  )
  assertJmError(await issueLibraryGrant(ctx, group, libraryId, 'person'), group, 409, 'JM_LIBRARY_DELETED')
  assertJmError(await setDefaultLibrary(ctx, group, { libraryId }), group, 409, 'JM_LIBRARY_DELETED')
  assertJmError(
    await deleteLibrary(ctx, group, libraryId, { confirmed: true }),
    group,
    409,
    'JM_LIBRARY_DELETED',
  )
  const task = taskOf(await createTask(ctx, group, projectId, taskBody()))
  const applied = await applyLibrary(ctx, group, projectId, task.id, { libraryId })
  assertJmError(applied, group, 409, 'JM_LIBRARY_DELETED')
}

async function deleteConfirmed(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
): Promise<{ id: string; name: string; deletedAt: string }> {
  const response = await deleteLibrary(ctx, group, libraryId, { confirmed: true })
  assert.equal(response.status, 200, response.text)
  const body = response.body as { status: string; library: { id: string; name: string; deletedAt: string } }
  assert.equal(body.status, 'ok')
  assert.equal(body.library.id, libraryId)
  return body.library
}

type TrashScenario = {
  ctx: PermissionContext
  group: SyntheticGroup
  projectId: string
  first: JmLibraryView
  second: JmLibraryView
}

async function prepareReadyLibrary(state: TrashScenario): Promise<void> {
  const { ctx, group, first } = state
  const person = personBytes(1)
  const voice = voiceBytes(1)
  const uploadedPerson = await uploadMedia(ctx, group, first.id, {
    role: 'person',
    fileName: '人物视频.MP4',
    contentType: 'video/mp4',
    bytes: person,
  })
  assert.equal(uploadedPerson.ticket.fileName, '人物参考.mp4')
  assert.equal(uploadedPerson.ticket.status, 'pending')
  assert.equal(uploadedPerson.record.status, 'registered')
  assert.equal(uploadedPerson.library.assetRevision, 1)
  assert.equal(uploadedPerson.library.ready, false)
  const uploadedVoice = await uploadMedia(ctx, group, first.id, {
    role: 'voice',
    fileName: '音色.MP3',
    contentType: 'audio/mpeg',
    bytes: voice,
  })
  assert.equal(uploadedVoice.ticket.fileName, '音色参考.mp3')
  assert.equal(uploadedVoice.library.assetRevision, 2)
  assert.equal(uploadedVoice.library.ready, true)
  assert.equal(uploadedVoice.library.media.person?.sha256, sha256Hex(person))
  assert.equal(uploadedVoice.library.media.person?.byteSize, person.length)
  assert.equal(uploadedVoice.library.media.voice?.sha256, sha256Hex(voice))
  assert.equal(uploadedVoice.library.media.voice?.byteSize, voice.length)
}

async function assertDefaultSetting(state: TrashScenario): Promise<void> {
  const { ctx, group, first } = state
  const setDefault = await setDefaultLibrary(ctx, group, { libraryId: first.id })
  assert.equal(setDefault.status, 200, setDefault.text)
  assert.deepEqual(setDefault.body, { status: 'ok', defaultLibraryId: first.id })
  assert.deepEqual((await setDefaultLibrary(ctx, group, { libraryId: null })).body, {
    status: 'ok',
    defaultLibraryId: null,
  })
  assert.deepEqual((await setDefaultLibrary(ctx, group, { libraryId: '' })).body, {
    status: 'ok',
    defaultLibraryId: null,
  })
  assert.equal((await setDefaultLibrary(ctx, group, { libraryId: first.id })).status, 200)
}

async function assertDeleteAndRestore(state: TrashScenario): Promise<void> {
  const { ctx, group, projectId, first, second } = state
  assertJmError(await deleteLibrary(ctx, group, second.id, {}), group, 400, 'JM_DELETE_CONFIRM_REQUIRED')
  assertJmError(
    await deleteLibrary(ctx, group, second.id, { confirmed: false }),
    group,
    400,
    'JM_DELETE_CONFIRM_REQUIRED',
  )
  assertJmError(
    await deleteLibrary(ctx, group, second.id, { confirmed: true, workspaceId: 'ws-forged' }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  const deletedSecond = await deleteConfirmed(ctx, group, second.id)
  assert.equal(deletedSecond.name, '待删除素材')
  assert.ok(!Number.isNaN(Date.parse(deletedSecond.deletedAt)))
  await sleep(10)
  const deletedFirst = await deleteConfirmed(ctx, group, first.id)
  assert.equal(deletedFirst.name, '主素材库')
  const trash = trashOf(await listTrash(ctx, group))
  assert.deepEqual(
    trash.map((entry) => entry.id),
    [first.id, second.id],
  )
  assert.ok(trash.every((entry) => Object.keys(entry).sort().join(',') === 'deletedAt,id,name'))
  const listed = listOf(await listLibraries(ctx, group))
  assert.equal(listed.defaultLibraryId, null)
  assert.deepEqual(listed.libraries, [])
  await assertDeletedAccess(ctx, group, projectId, first.id)
  assertJmError(await restoreLibrary(ctx, group, first.id, { force: true }), group, 400, 'INVALID_JM_INPUT')
  const restored = libraryOf(await restoreLibrary(ctx, group, first.id))
  assert.equal(restored.name, '主素材库')
  assert.equal(restored.ready, true)
  assert.equal(restored.assetRevision, 2)
  assert.equal(restored.media.person?.byteSize, personBytes(1).length)
  assert.equal(restored.media.voice?.byteSize, voiceBytes(1).length)
  assertJmError(await restoreLibrary(ctx, group, first.id), group, 409, 'JM_LIBRARY_RESTORE_CONFLICT')
  assertJmError(await restoreLibrary(ctx, group, 'jml_missing'), group, 404, 'JM_LIBRARY_NOT_FOUND')
  const afterRestore = listOf(await listLibraries(ctx, group))
  assert.equal(afterRestore.defaultLibraryId, null)
  assert.deepEqual(
    afterRestore.libraries.map((entry) => entry.id),
    [first.id],
  )
  assert.deepEqual(
    trashOf(await listTrash(ctx, group)).map((entry) => entry.id),
    [second.id],
  )
}

export async function runTrashDefaultScenario(ctx: PermissionContext): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-lib-trash', 'jm')
  const project = await createNamedProject(ctx, group, '回收站项目')
  const first = await createLibrary(ctx, group, libraryBody({ name: '主素材库' }))
  const second = await createLibrary(ctx, group, libraryBody({ name: '待删除素材' }))
  const state: TrashScenario = { ctx, group, projectId: project.id, first, second }
  await prepareReadyLibrary(state)
  await assertDefaultSetting(state)
  await assertDeleteAndRestore(state)
}
