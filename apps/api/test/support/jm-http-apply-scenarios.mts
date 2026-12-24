import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { sha256Hex } from './assets-http-flow.mts'
import {
  applyLibrary,
  assertJmError,
  createTask,
  defaultAuthorization,
  fetchGrant,
  getTask,
  grantOf,
  issueLibraryGrant,
  libraryBody,
  sendCreateLibrary,
  taskBody,
  taskOf,
  personBytes,
  voiceBytes,
} from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import type { JmLibraryView, JmRole, JmTaskMediaView, JmTaskView } from './jm-http-types.mts'

export type TemplateFields = {
  name: string
  kind: string
  script: string
  speed: number
  budget: number
  spent: number
  segments: Record<string, unknown>[]
}

export type CopyExpectation = {
  role: JmRole
  fileName: string
  contentType: string
  bytes: Buffer
  library: JmLibraryView
  revision: number
}

export function assertTemplateFields(task: JmTaskView, expected: TemplateFields): void {
  assert.equal(task.name, expected.name)
  assert.equal(task.kind, expected.kind)
  assert.equal(task.script, expected.script)
  assert.equal(task.speed, expected.speed)
  assert.equal(task.budget, expected.budget)
  assert.equal(task.spent, expected.spent)
  assert.deepEqual(task.segments, expected.segments)
}

export function assertTaskMediaCopy(copy: JmTaskMediaView | null, expected: CopyExpectation): void {
  assert.ok(copy, '任务应包含对应媒体副本')
  assert.equal(copy.role, expected.role)
  assert.equal(copy.fileName, expected.fileName)
  assert.equal(copy.contentType, expected.contentType)
  assert.equal(copy.byteSize, expected.bytes.length)
  assert.equal(copy.sha256, sha256Hex(expected.bytes))
  assert.equal(copy.sourceLibraryId, expected.library.id)
  assert.equal(copy.sourceLibraryName, expected.library.name)
  assert.equal(copy.sourceLibraryRevision, expected.revision)
  assert.ok(!Number.isNaN(Date.parse(copy.createdAt)))
}

function templateSegments(): Record<string, unknown>[] {
  return [
    { index: 0, text: '第一段', file: null, nested: { keep: true }, tags: ['a', 1] },
    { index: 1, text: '第二段', files: [] },
  ]
}

async function assertTaskCreateValidation(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
): Promise<void> {
  const bodies: Record<string, unknown>[] = [
    { kind: 'narration', script: 'x', speed: 1, budget: 1 },
    taskBody({ name: '   ' }),
    taskBody({ kind: 'unknown' }),
    taskBody({ script: 12 }),
    taskBody({ speed: 0 }),
    taskBody({ budget: -1 }),
    taskBody({ spent: -1 }),
    taskBody({ segments: 'bad' }),
    taskBody({ workspaceId: 'ws-forged' }),
  ]
  for (const body of bodies) {
    assertJmError(await createTask(ctx, group, projectId, body), group, 400, 'INVALID_JM_INPUT')
  }
}

async function assertApplyValidation(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  libraryId: string,
): Promise<void> {
  assertJmError(
    await applyLibrary(ctx, group, projectId, taskId, { libraryId: 'bad/id' }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await applyLibrary(ctx, group, projectId, taskId, { libraryId, taskId }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await applyLibrary(ctx, group, projectId, 'jmt_missing', { libraryId }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assertJmError(
    await applyLibrary(ctx, group, projectId, taskId, { libraryId: 'jml_missing' }),
    group,
    404,
    'JM_LIBRARY_NOT_FOUND',
  )
  assertJmError(await getTask(ctx, group, projectId, 'jmt_missing'), group, 404, 'JM_TASK_NOT_FOUND')
}

async function assertLockedTasks(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  libraryId: string,
): Promise<void> {
  const spentTask = taskOf(await createTask(ctx, group, projectId, taskBody({ spent: 25 })), 201)
  assert.equal(spentTask.spent, 25)
  assert.equal(spentTask.version, 1)
  const lockedBySpent = await applyLibrary(ctx, group, projectId, spentTask.id, { libraryId })
  assertJmError(lockedBySpent, group, 409, 'JM_TASK_LOCKED')
  assert.ok(String((lockedBySpent.body as { message: string }).message).includes('重新制作'))
  const unchanged = taskOf(await getTask(ctx, group, projectId, spentTask.id), 200)
  assert.equal(unchanged.version, 1)
  assert.equal(unchanged.libraryId, null)
  assert.deepEqual(unchanged.media, { person: null, voice: null })
  const fileTask = taskOf(
    await createTask(
      ctx,
      group,
      projectId,
      taskBody({ segments: [{ index: 0, text: '已生成', file: 'seg-1.mp4' }] }),
    ),
    201,
  )
  assertJmError(
    await applyLibrary(ctx, group, projectId, fileTask.id, { libraryId }),
    group,
    409,
    'JM_TASK_LOCKED',
  )
}

type ApplyState = {
  ctx: PermissionContext
  group: SyntheticGroup
  projectId: string
  person: Buffer
  voice: Buffer
  library: JmLibraryView
  expected: TemplateFields
}

async function createDraftTask(state: ApplyState): Promise<JmTaskView> {
  const { ctx, group, projectId, expected } = state
  const created = taskOf(
    await createTask(ctx, group, projectId, {
      name: `  ${expected.name}  `,
      kind: expected.kind,
      script: expected.script,
      speed: expected.speed,
      budget: expected.budget,
      segments: expected.segments,
    }),
    201,
  )
  assert.match(created.id, /^jmt_/u)
  assert.equal(created.projectId, projectId)
  assert.equal(created.version, 1)
  assert.equal(created.libraryId, null)
  assert.equal(created.libraryName, null)
  assert.equal(created.materialRevision, null)
  assert.deepEqual(created.media, { person: null, voice: null })
  assertTemplateFields(created, expected)
  return created
}

async function assertAppliedTask(state: ApplyState, created: JmTaskView): Promise<JmTaskView> {
  const { ctx, group, projectId, person, voice, library, expected } = state
  const applied = taskOf(
    await applyLibrary(ctx, group, projectId, created.id, { libraryId: library.id }),
    200,
  )
  assertTemplateFields(applied, expected)
  assert.equal(applied.version, 2)
  assert.equal(applied.libraryId, library.id)
  assert.equal(applied.libraryName, '模板素材')
  assert.match(applied.materialRevision ?? '', /^[0-9a-f]{16}$/u)
  assertTaskMediaCopy(applied.media.person, {
    role: 'person',
    fileName: '人物参考.mp4',
    contentType: 'video/mp4',
    bytes: person,
    library,
    revision: 2,
  })
  assertTaskMediaCopy(applied.media.voice, {
    role: 'voice',
    fileName: '音色参考.mp3',
    contentType: 'audio/mpeg',
    bytes: voice,
    library,
    revision: 2,
  })
  assert.deepEqual(taskOf(await getTask(ctx, group, projectId, created.id), 200), applied)
  return applied
}

async function assertReapplyStable(state: ApplyState, applied: JmTaskView): Promise<void> {
  const { ctx, group, projectId, library, expected } = state
  const reapplied = taskOf(
    await applyLibrary(ctx, group, projectId, applied.id, { libraryId: library.id }),
    200,
  )
  assert.equal(reapplied.version, 3)
  assert.notEqual(reapplied.materialRevision, applied.materialRevision)
  assertTemplateFields(reapplied, expected)
  assert.equal(reapplied.media.voice?.sha256, applied.media.voice?.sha256)
  assert.equal(reapplied.media.voice?.sourceLibraryRevision, 2)
}

export async function runApplyScenario(ctx: PermissionContext): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-apply', 'jm')
  const project = await createNamedProject(ctx, group, '模板套用项目')
  const person = personBytes(5)
  const voice = voiceBytes(5, 24)
  const library = await createReadyLibrary(ctx, group, { name: '模板素材', seed: 5, person, voice })
  assert.equal(library.assetRevision, 2)
  const expected: TemplateFields = {
    name: '口播模板任务',
    kind: 'narration',
    script: '保留的文案内容',
    speed: 4.2,
    budget: 300,
    spent: 0,
    segments: templateSegments(),
  }
  const state: ApplyState = { ctx, group, projectId: project.id, person, voice, library, expected }
  const created = await createDraftTask(state)
  const applied = await assertAppliedTask(state, created)
  await assertReapplyStable(state, applied)
  await assertApplyValidation(ctx, group, project.id, created.id, library.id)
  await assertTaskCreateValidation(ctx, group, project.id)
  await assertLockedTasks(ctx, group, project.id, library.id)
}

async function assertMismatchAndExpired(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
): Promise<void> {
  const tourLibrary = await createReadyLibrary(ctx, group, { name: '巡览素材', purpose: 'tour', seed: 21 })
  const mismatchTask = taskOf(await createTask(ctx, group, projectId, taskBody()), 201)
  assertJmError(
    await applyLibrary(ctx, group, projectId, mismatchTask.id, { libraryId: tourLibrary.id }),
    group,
    409,
    'JM_PURPOSE_MISMATCH',
  )
  const stillEmpty = taskOf(await getTask(ctx, group, projectId, mismatchTask.id), 200)
  assert.equal(stillEmpty.version, 1)
  assert.equal(stillEmpty.libraryId, null)
  assert.deepEqual(stillEmpty.media, { person: null, voice: null })
  const expiredLibrary = await createReadyLibrary(ctx, group, {
    name: '过期素材',
    seed: 22,
    authorization: defaultAuthorization({ validUntil: '2020-01-01T00:00:00.000Z' }),
  })
  assertJmError(
    await applyLibrary(ctx, group, projectId, mismatchTask.id, { libraryId: expiredLibrary.id }),
    group,
    403,
    'JM_AUTHORIZATION_EXPIRED',
  )
  assertJmError(
    await issueLibraryGrant(ctx, group, expiredLibrary.id, 'person', { purpose: 'transfer' }),
    group,
    403,
    'JM_AUTHORIZATION_EXPIRED',
  )
  const preview = grantOf(await issueLibraryGrant(ctx, group, expiredLibrary.id, 'person'))
  assert.deepEqual((await fetchGrant(preview)).bytes, personBytes(22))
}

async function assertExternalDenied(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
): Promise<void> {
  const library = await createReadyLibrary(ctx, group, {
    name: '禁止外发素材',
    seed: 23,
    authorization: defaultAuthorization({ externalTransmission: false }),
  })
  const task = taskOf(await createTask(ctx, group, projectId, taskBody()), 201)
  assertJmError(
    await applyLibrary(ctx, group, projectId, task.id, { libraryId: library.id }),
    group,
    403,
    'JM_AUTHORIZATION_DENIED',
  )
  assertJmError(
    await issueLibraryGrant(ctx, group, library.id, 'voice', { purpose: 'transfer' }),
    group,
    403,
    'JM_AUTHORIZATION_DENIED',
  )
  const preview = grantOf(await issueLibraryGrant(ctx, group, library.id, 'voice'))
  assert.deepEqual((await fetchGrant(preview)).bytes, voiceBytes(23))
}

async function assertAllowedProjects(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectIds: { primary: string; secondary: string },
): Promise<void> {
  const { primary, secondary } = projectIds
  const secondaryLibrary = await createReadyLibrary(ctx, group, {
    name: '仅乙项目素材',
    seed: 24,
    authorization: defaultAuthorization({ allowedProjects: [secondary] }),
  })
  const primaryTask = taskOf(await createTask(ctx, group, primary, taskBody()), 201)
  assertJmError(
    await applyLibrary(ctx, group, primary, primaryTask.id, { libraryId: secondaryLibrary.id }),
    group,
    403,
    'JM_AUTHORIZATION_DENIED',
  )
  const secondaryTask = taskOf(await createTask(ctx, group, secondary, taskBody()), 201)
  const applied = taskOf(
    await applyLibrary(ctx, group, secondary, secondaryTask.id, { libraryId: secondaryLibrary.id }),
    200,
  )
  assert.equal(applied.version, 2)
  assert.equal(applied.libraryId, secondaryLibrary.id)
  assert.equal(applied.media.person?.sha256, sha256Hex(personBytes(24)))
  const transfer = grantOf(
    await issueLibraryGrant(ctx, group, secondaryLibrary.id, 'voice', { purpose: 'transfer' }),
  )
  assert.deepEqual((await fetchGrant(transfer)).bytes, voiceBytes(24))
  const primaryLibrary = await createReadyLibrary(ctx, group, {
    name: '仅甲项目素材',
    seed: 25,
    authorization: defaultAuthorization({ allowedProjects: [primary] }),
  })
  const allowed = taskOf(
    await applyLibrary(ctx, group, primary, primaryTask.id, { libraryId: primaryLibrary.id }),
    200,
  )
  assert.equal(allowed.libraryId, primaryLibrary.id)
  assert.equal(allowed.media.voice?.sha256, sha256Hex(voiceBytes(25)))
}

async function assertCrossScopeAllowedProjects(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const foreignGroup = await createSyntheticGroup(ctx, 'jm-apply-foreign', 'jm')
  const foreignProject = await createNamedProject(ctx, foreignGroup, '外部项目')
  const response = await sendCreateLibrary(
    ctx,
    group,
    libraryBody({ authorization: defaultAuthorization({ allowedProjects: [foreignProject.id] }) }),
  )
  assertJmError(response, group, 400, 'INVALID_JM_INPUT')
}

export async function runAuthorizationScenario(ctx: PermissionContext): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-authorization', 'jm')
  const primary = await createNamedProject(ctx, group, '授权目标项目甲')
  const secondary = await createNamedProject(ctx, group, '授权目标项目乙')
  await assertMismatchAndExpired(ctx, group, primary.id)
  await assertExternalDenied(ctx, group, primary.id)
  await assertAllowedProjects(ctx, group, { primary: primary.id, secondary: secondary.id })
  await assertCrossScopeAllowedProjects(ctx, group)
}
