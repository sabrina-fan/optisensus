import assert from 'node:assert/strict'
import { assertJmError, assertJmSafe, createTask, jmTaskPath, taskOf } from './jm-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  workbenchForbiddenBody,
} from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  deleteTask,
  jmTaskTrashPath,
  listTaskTrash,
  purgeTask,
  restoreTask,
  taskTrashOf,
  trashEntryOf,
} from './jm-016-recycle-flow.mts'
import { recycleTaskBody, type RecycleBase } from './jm-016-recycle-scenario-support.mts'
import type { CoreFixture } from './jm-016-recycle-core-a.mts'

async function viewerRequest(
  base: RecycleBase,
  fixture: CoreFixture,
  viewer: { cookie: string; userId: string; email: string },
  request: { method: 'GET' | 'POST' | 'PUT'; path: string; body?: unknown },
) {
  const response = await base.ctx.client.request(request.path, {
    method: request.method,
    cookie: viewer.cookie,
    ...(request.body === undefined ? {} : { body: request.body }),
  })
  assertJmSafe(response, fixture.group, [viewer.userId, viewer.email])
  return response
}

async function createViewer(base: RecycleBase, fixture: CoreFixture) {
  const { ctx } = base
  const { group, project, task1 } = fixture
  const viewerDeleted = trashEntryOf(await deleteTask(ctx, group, project.id, task1.id, { confirmed: true }))
  const viewer = await createActiveAccount(ctx, 'jm-recycle-viewer@example.test', '回收只读成员')
  const invitationId = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  return { viewer, viewerDeleted }
}

export async function assertViewerAndAnonymous(base: RecycleBase, fixture: CoreFixture): Promise<void> {
  const { ctx } = base
  const { group, project, task1 } = fixture
  const { viewer, viewerDeleted } = await createViewer(base, fixture)
  assert.equal(
    taskTrashOf(
      await viewerRequest(base, fixture, viewer, { method: 'GET', path: jmTaskTrashPath(group, project.id) }),
    ).length,
    1,
  )
  for (const action of ['delete', 'restore', 'purge']) {
    assertJmError(
      await viewerRequest(base, fixture, viewer, {
        method: 'POST',
        path: `${jmTaskPath(group, project.id)}/${task1.id}/${action}`,
        body: { confirmed: true },
      }),
      group,
      403,
      'ROLE_FORBIDDEN',
    )
  }
  assertJmError(
    await viewerRequest(base, fixture, viewer, {
      method: 'GET',
      path: `${jmTaskPath(group, project.id)}/${task1.id}`,
    }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  const anonymous = await ctx.client.request(jmTaskTrashPath(group, project.id))
  assertJmSafe(anonymous, group)
  assert.equal(anonymous.status, 401)
  assert.equal((anonymous.body as { code?: string }).code, 'SESSION_REQUIRED')
  const restoredTask1 = taskOf(
    await restoreTask(ctx, group, project.id, task1.id, { expectedVersion: viewerDeleted.version }),
    200,
  )
  assert.equal(restoredTask1.version, viewerDeleted.version + 1)
}

export async function assertCrossProjectIsolation(base: RecycleBase, fixture: CoreFixture): Promise<void> {
  const { ctx } = base
  const { group, project } = fixture
  const projectB = await createNamedProject(ctx, group, '回收项目乙')
  assert.deepEqual(taskTrashOf(await listTaskTrash(ctx, group, projectB.id)), [])
  const taskB = taskOf(await createTask(ctx, group, projectB.id, recycleTaskBody('乙项目任务')), 201)
  const deletedB = trashEntryOf(await deleteTask(ctx, group, projectB.id, taskB.id, { confirmed: true }))
  assert.deepEqual(
    taskTrashOf(await listTaskTrash(ctx, group, project.id)).map((entry) => entry.id),
    [],
  )
  assert.deepEqual(
    taskTrashOf(await listTaskTrash(ctx, group, projectB.id)).map((entry) => entry.id),
    [taskB.id],
  )
  assertJmError(
    await restoreTask(ctx, group, project.id, taskB.id, { expectedVersion: deletedB.version }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assertJmError(
    await purgeTask(ctx, group, project.id, taskB.id, { confirmed: true }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assertJmError(
    await deleteTask(ctx, group, project.id, taskB.id, { confirmed: true }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assert.equal(taskTrashOf(await listTaskTrash(ctx, group, projectB.id)).length, 1)
}

export async function assertCrossWorkspaceIsolation(base: RecycleBase, fixture: CoreFixture): Promise<void> {
  const { ctx } = base
  const { group } = fixture
  const projectB = await createNamedProject(ctx, group, '跨空间项目乙')
  const taskB = taskOf(await createTask(ctx, group, projectB.id, recycleTaskBody('跨空间任务')), 201)
  await deleteTask(ctx, group, projectB.id, taskB.id, { confirmed: true })
  const otherGroup = await createSyntheticGroup(ctx, 'jm-recycle-other', 'jm')
  const otherProject = await createNamedProject(ctx, otherGroup, '其他空间项目')
  assert.deepEqual(taskTrashOf(await listTaskTrash(ctx, otherGroup, otherProject.id)), [])
  const crossWorkspaceList = await ctx.client.request(jmTaskTrashPath(otherGroup, otherProject.id), {
    cookie: group.account.cookie,
  })
  assertJmSafe(crossWorkspaceList, otherGroup, [group.account.userId, group.account.email])
  assert.equal(crossWorkspaceList.status, 403)
  assert.deepEqual(crossWorkspaceList.body, workbenchForbiddenBody)
  const crossWorkspaceRestore = await ctx.client.request(
    `${jmTaskPath(otherGroup, otherProject.id)}/${taskB.id}/restore`,
    { method: 'POST', cookie: group.account.cookie, body: {} },
  )
  assertJmSafe(crossWorkspaceRestore, otherGroup, [group.account.userId, group.account.email])
  assert.equal(crossWorkspaceRestore.status, 403)
  assert.deepEqual(crossWorkspaceRestore.body, workbenchForbiddenBody)
  const crossWorkspaceRestoreFromOther = await ctx.client.request(
    `${jmTaskPath(group, projectB.id)}/${taskB.id}/restore`,
    { method: 'POST', cookie: otherGroup.account.cookie, body: {} },
  )
  assertJmSafe(crossWorkspaceRestoreFromOther, group, [otherGroup.account.userId, otherGroup.account.email])
  assert.equal(crossWorkspaceRestoreFromOther.status, 403)
  assert.deepEqual(crossWorkspaceRestoreFromOther.body, workbenchForbiddenBody)
  const restoredB = taskOf(await restoreTask(ctx, group, projectB.id, taskB.id, {}), 200)
  assert.equal(restoredB.id, taskB.id)
  assert.deepEqual(taskTrashOf(await listTaskTrash(ctx, group, projectB.id)), [])
}
