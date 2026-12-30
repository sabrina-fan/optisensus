import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  inviteMember,
  workbenchForbiddenBody,
  type ActiveAccount,
  type PermissionContext,
} from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  applyLibrary,
  assertJmError,
  assertJmSafe,
  createTask,
  deleteLibrary,
  fetchGrant,
  getLibrary,
  getTask,
  grantOf,
  issueLibraryGrant,
  issueTaskGrant,
  jmLibraryPath,
  jmSend,
  jmTaskPath,
  libraryBody,
  libraryOf,
  listOf,
  personBytes,
  sendCreateLibrary,
  setDefaultLibrary,
  taskBody,
  taskOf,
  trashOf,
  voiceBytes,
} from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import type { JmLibraryView, JmTaskView } from './jm-http-types.mts'

type AccessState = {
  ctx: PermissionContext
  group: SyntheticGroup
  project: ProjectIdentity
  library: JmLibraryView
  task: JmTaskView
}

type ScopedRequest = (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<ApiResponse>

function clientFor(
  ctx: PermissionContext,
  group: SyntheticGroup,
  cookie: string,
  hidden: readonly string[] = [],
): ScopedRequest {
  return async (method, path, body) => {
    const response = await ctx.client.request(path, {
      method,
      cookie,
      ...(body === undefined ? {} : { body }),
    })
    assertJmSafe(response, group, hidden)
    return response
  }
}

async function assertAnonymousAndCrossScope(state: AccessState): Promise<void> {
  const { ctx, group, library, task } = state
  const anonymous = await ctx.client.request(jmLibraryPath(group))
  assertJmSafe(anonymous, group)
  assert.equal(anonymous.status, 401)
  assert.equal((anonymous.body as { code?: string }).code, 'SESSION_REQUIRED')
  const anonymousCreate = await ctx.client.request(jmLibraryPath(group), {
    method: 'POST',
    body: libraryBody(),
  })
  assertJmSafe(anonymousCreate, group)
  assert.equal(anonymousCreate.status, 401)
  const other = await createSyntheticGroup(ctx, 'jm-access-other', 'jm')
  const crossWorkspace = await ctx.client.request(
    `/v1/workbench/workspaces/${other.workspaceId}/workbenches/jm/jm/library`,
    { cookie: group.account.cookie },
  )
  assertJmSafe(crossWorkspace, group, [other.workspaceId, other.namespace])
  assert.equal(crossWorkspace.status, 403)
  assert.deepEqual(crossWorkspace.body, workbenchForbiddenBody)
  assertJmError(
    await jmSend(ctx, other, 'GET', `${jmLibraryPath(other)}/${library.id}`),
    other,
    404,
    'JM_LIBRARY_NOT_FOUND',
  )
  assertJmError(await issueLibraryGrant(ctx, other, library.id, 'person'), other, 404, 'JM_LIBRARY_NOT_FOUND')
  const otherProject = await createNamedProject(ctx, other, '其他组项目')
  const otherTask = taskOf(await createTask(ctx, other, otherProject.id, taskBody()), 201)
  assertJmError(
    await applyLibrary(ctx, other, otherProject.id, otherTask.id, { libraryId: library.id }),
    other,
    404,
    'JM_LIBRARY_NOT_FOUND',
  )
  const second = await createNamedProject(ctx, group, '权限项目乙')
  assertJmError(await getTask(ctx, group, second.id, task.id), group, 404, 'JM_TASK_NOT_FOUND')
  assertJmError(
    await applyLibrary(ctx, group, second.id, task.id, { libraryId: library.id }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assertJmError(
    await issueTaskGrant(ctx, group, { project: second.id, taskId: task.id, role: 'voice' }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
}

async function assertWorkbenchAndEntitlement(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const icGroup = await createSyntheticGroup(ctx, 'jm-access-ic', 'ic')
  const icProject = await createNamedProject(ctx, icGroup, 'IC 项目')
  assertJmError(
    await jmSend(ctx, icGroup, 'GET', jmLibraryPath(icGroup)),
    icGroup,
    403,
    'JM_WORKBENCH_FORBIDDEN',
  )
  assertJmError(
    await createTask(ctx, icGroup, icProject.id, taskBody()),
    icGroup,
    403,
    'JM_WORKBENCH_FORBIDDEN',
  )
  assertJmError(await getTask(ctx, icGroup, icProject.id, 'jmt_any'), icGroup, 403, 'JM_WORKBENCH_FORBIDDEN')
  const account = await createActiveAccount(ctx, 'jm-access-noent@example.test', '无权益成员')
  const workspaceId = await createWorkspace(ctx, '无权益空间', account.email)
  const noEntitlement = await ctx.client.request(
    `/v1/workbench/workspaces/${workspaceId}/workbenches/jm/jm/library`,
    { cookie: account.cookie },
  )
  assertJmSafe(noEntitlement, group, [account.userId, account.email, workspaceId])
  assert.equal(noEntitlement.status, 403)
  assert.deepEqual(noEntitlement.body, workbenchForbiddenBody)
  const invalidWorkbench = await ctx.client.request(
    `/v1/workbench/workspaces/${group.workspaceId}/workbenches/unknown/jm/library`,
    { cookie: group.account.cookie },
  )
  assertJmSafe(invalidWorkbench, group)
  assert.equal(invalidWorkbench.status, 403)
  assert.deepEqual(invalidWorkbench.body, workbenchForbiddenBody)
}

async function assertTamperedBodies(state: AccessState): Promise<void> {
  const { ctx, group, project, library, task } = state
  const responses = [
    await sendCreateLibrary(ctx, group, { ...libraryBody(), actorId: 'u' }),
    await createTask(ctx, group, project.id, taskBody({ ownerNamespace: 'ns_forged' })),
    await applyLibrary(ctx, group, project.id, task.id, {
      libraryId: library.id,
      projectId: project.id,
    }),
    await deleteLibrary(ctx, group, library.id, { confirmed: true, workbench: 'jm' }),
    await setDefaultLibrary(ctx, group, { libraryId: library.id, clientId: 'c' }),
    await issueLibraryGrant(ctx, group, library.id, 'person', { purpose: 'preview', userId: 'u' }),
  ]
  for (const response of responses) {
    assertJmError(response, group, 400, 'INVALID_JM_INPUT')
  }
  assert.equal(libraryOf(await getLibrary(ctx, group, library.id)).id, library.id)
}

async function assertViewerReads(state: AccessState, asViewer: ScopedRequest): Promise<void> {
  const { group, project, library, task } = state
  const listed = listOf(await asViewer('GET', jmLibraryPath(group)))
  assert.ok(listed.libraries.some((entry) => entry.id === library.id))
  assert.equal(libraryOf(await asViewer('GET', `${jmLibraryPath(group)}/${library.id}`)).id, library.id)
  assert.deepEqual(trashOf(await asViewer('GET', `${jmLibraryPath(group)}/trash`)), [])
  const fetchedTask = taskOf(await asViewer('GET', `${jmTaskPath(group, project.id)}/${task.id}`), 200)
  assert.equal(fetchedTask.libraryId, library.id)
  const grant = grantOf(
    await asViewer('POST', `${jmLibraryPath(group)}/${library.id}/media/person/read-grants`, {}),
  )
  assert.deepEqual((await fetchGrant(grant)).bytes, personBytes(51))
  const taskGrant = grantOf(
    await asViewer('POST', `${jmTaskPath(group, project.id)}/${task.id}/media/voice/read-grants`, {}),
  )
  assert.deepEqual((await fetchGrant(taskGrant)).bytes, voiceBytes(51))
}

async function assertViewerDenied(state: AccessState, asViewer: ScopedRequest): Promise<void> {
  const { group, project, library, task } = state
  const calls: { method: 'GET' | 'POST'; path: string; body?: unknown }[] = [
    { method: 'POST', path: jmLibraryPath(group), body: libraryBody() },
    { method: 'POST', path: `${jmLibraryPath(group)}/${library.id}/rename`, body: { name: '越权改名' } },
    { method: 'POST', path: `${jmLibraryPath(group)}/${library.id}/delete`, body: { confirmed: true } },
    { method: 'POST', path: `${jmLibraryPath(group)}/${library.id}/restore`, body: {} },
    { method: 'POST', path: `${jmLibraryPath(group)}/default`, body: { libraryId: library.id } },
    {
      method: 'POST',
      path: `${jmLibraryPath(group)}/${library.id}/uploads`,
      body: { role: 'person', fileName: 'a.mp4', contentType: 'video/mp4', byteSize: 4 },
    },
    { method: 'POST', path: jmTaskPath(group, project.id), body: taskBody() },
    {
      method: 'POST',
      path: `${jmTaskPath(group, project.id)}/${task.id}/apply-library`,
      body: { libraryId: library.id },
    },
  ]
  for (const expectedVersion of [task.version, task.version - 1]) {
    calls.push({
      method: 'POST',
      path: `${jmTaskPath(group, project.id)}/${task.id}/apply-library`,
      body: { libraryId: library.id, expectedVersion },
    })
  }
  for (const call of calls) {
    const response = await asViewer(call.method, call.path, call.body)
    assertJmError(response, group, 403, 'ROLE_FORBIDDEN')
  }
  const unchanged = libraryOf(await getLibrary(state.ctx, group, library.id))
  assert.equal(unchanged.id, library.id)
  assert.equal(taskOf(await getTask(state.ctx, group, project.id, task.id), 200).version, 2)
}

async function attachViewer(state: AccessState): Promise<{ viewer: ActiveAccount; asViewer: ScopedRequest }> {
  const { ctx, group } = state
  const viewer = await createActiveAccount(ctx, 'sh001-jm-viewer@example.test', 'JM 只读成员')
  const invitationId = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  return { viewer, asViewer: clientFor(ctx, group, viewer.cookie, [viewer.userId, viewer.email]) }
}

export async function runAccessIsolationScenario(ctx: PermissionContext): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-access', 'jm')
  const project = await createNamedProject(ctx, group, '权限项目甲')
  const library = await createReadyLibrary(ctx, group, { name: '权限素材', seed: 51 })
  const created = taskOf(await createTask(ctx, group, project.id, taskBody({ name: '权限任务' })), 201)
  const task = taskOf(await applyLibrary(ctx, group, project.id, created.id, { libraryId: library.id }), 200)
  assert.ok(!('workspaceId' in task))
  assert.ok(!('ownerNamespace' in library))
  const state: AccessState = { ctx, group, project, library, task }
  await assertAnonymousAndCrossScope(state)
  await assertWorkbenchAndEntitlement(ctx, group)
  await assertTamperedBodies(state)
  const { asViewer } = await attachViewer(state)
  await assertViewerReads(state, asViewer)
  await assertViewerDenied(state, asViewer)
}
