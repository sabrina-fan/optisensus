import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  type ActiveAccount,
} from './permissions-http-flow.mts'
import { createNamedProject, type SyntheticGroup } from './projects-http-flow.mts'
import {
  assertGalleryFailure,
  assertNoGalleryLeak,
  clipAction,
  createClip,
  createTask,
  createTemplate,
  galleryPath,
  galleryProjectPath,
  listClips,
  listEntries,
  listTasks,
  listTemplates,
  postTaskRaw,
  readEntry,
  readTask,
  readTemplate,
} from './gallery-http-client.mts'
import {
  authorized,
  clipBody,
  entryBody,
  galleryGroup,
  galleryProject,
  seedEntries,
} from './gallery-http-fixtures.mts'
import { verifyTamperedInputs, type GalleryIsolationState } from './gallery-http-tampering.mts'

const roleForbiddenMessage = '当前角色无权执行该操作'

type IsolationState = GalleryIsolationState

async function verifyUnauthenticated(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
): Promise<void> {
  const task = {
    title: '匿名任务',
    templateId: 'tpl_00000000-0000-0000-0000-000000000000',
    templateVersion: 1,
    items: [{ itemKey: 'a', label: '一', binding: { kind: 'none' } }],
  }
  const entry = entryBody({
    entryKey: 'ANON-001',
    library: 'opus',
    name: '匿名条目',
    family: 'OPUS',
    note: '',
    coverSource: 'source',
    previewSource: 'source',
    authorization: authorized('LIC-ANON'),
  })
  const requests = await Promise.all([
    ctx.client.request(`${galleryPath(group)}/entries`),
    ctx.client.request(`${galleryPath(group)}/templates`),
    ctx.client.request(`${galleryProjectPath(group, projectId)}/history-clips`),
    ctx.client.request(`${galleryProjectPath(group, projectId)}/tasks`),
    ctx.client.request(`${galleryPath(group)}/entries`, { method: 'POST', body: entry }),
    ctx.client.request(`${galleryProjectPath(group, projectId)}/tasks`, { method: 'POST', body: task }),
  ])
  for (const response of requests) {
    assert.equal(response.status, 401)
    assert.ok(!response.text.includes(group.namespace))
    assert.ok(!response.text.includes(group.workspaceId))
  }
}

async function verifyOtherWorkspaceDenied(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: IsolationState,
): Promise<void> {
  const other = await galleryGroup(ctx, 'isolation-other')
  const denied = await ctx.client.request(`${galleryPath(group)}/entries`, {
    cookie: other.account.cookie,
  })
  assertGalleryFailure(denied, 403, 'WORKBENCH_FORBIDDEN', [group.namespace, state.entries['OPUS-001'].name])
  assert.deepEqual(await listEntries(ctx, other), [])
  const missingEntry = await readEntry(ctx, other, 'OPUS-001')
  assertGalleryFailure(missingEntry, 404, 'GALLERY_ENTRY_NOT_FOUND', [
    group.namespace,
    state.entries['OPUS-001'].name,
  ])
  assert.deepEqual(await listTemplates(ctx, other), [])
  const missingTemplate = await readTemplate(ctx, other, state.template.templateId)
  assertGalleryFailure(missingTemplate, 404, 'TEMPLATE_NOT_FOUND', [group.namespace, state.template.name])
  const deniedProject = await readTask(ctx, other, state.projectId, state.task.taskId)
  assertGalleryFailure(deniedProject, 403, 'PROJECT_FORBIDDEN', [
    group.namespace,
    other.namespace,
    state.task.title,
    state.task.taskId,
  ])
  const otherProject = await createNamedProject(ctx, other, '其他工作区项目')
  const foreignTemplate = await postTaskRaw(ctx, other, otherProject.id, {
    title: '跨区模板任务',
    templateId: state.template.templateId,
    templateVersion: 1,
    items: [{ itemKey: 'a', label: '一', binding: { kind: 'none' } }],
  })
  assertGalleryFailure(foreignTemplate, 404, 'TEMPLATE_NOT_FOUND', [
    group.namespace,
    state.template.name,
    state.template.templateId,
  ])
}

async function verifyRotatedNamespace(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: IsolationState,
): Promise<void> {
  const workspaceId = await createWorkspace(ctx, '隔离轮换空间', group.account.email)
  const namespace = await grantEntitlement(ctx, group.account.cookie, workspaceId, 'cy')
  assert.notEqual(namespace, group.namespace)
  const rotated: SyntheticGroup = { account: group.account, workspaceId, namespace, workbench: 'cy' }
  assert.deepEqual(await listEntries(ctx, rotated), [])
  assert.deepEqual(await listTemplates(ctx, rotated), [])
  const entry = await readEntry(ctx, rotated, 'OPUS-001')
  assertGalleryFailure(entry, 404, 'GALLERY_ENTRY_NOT_FOUND', [
    group.namespace,
    state.entries['OPUS-001'].name,
  ])
  const template = await readTemplate(ctx, rotated, state.template.templateId)
  assertGalleryFailure(template, 404, 'TEMPLATE_NOT_FOUND', [group.namespace, state.template.name])
}

async function verifyCrossProject(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: IsolationState,
): Promise<void> {
  const projectB = await createNamedProject(ctx, group, '隔离项目乙')
  assert.deepEqual(await listClips(ctx, group, projectB.id), [])
  assert.deepEqual(await listTasks(ctx, group, projectB.id), [])
  const missingTask = await readTask(ctx, group, projectB.id, state.task.taskId)
  assertGalleryFailure(missingTask, 404, 'GALLERY_TASK_NOT_FOUND', [state.task.title, group.namespace])
  const deleteClip = await clipAction(ctx, group, projectB.id, state.clip.clipId, 'delete')
  assertGalleryFailure(deleteClip, 404, 'HISTORY_NOT_FOUND', [state.clip.title, group.namespace])
  const restoreClip = await clipAction(ctx, group, projectB.id, state.clip.clipId, 'restore')
  assertGalleryFailure(restoreClip, 404, 'HISTORY_NOT_FOUND', [state.clip.title, group.namespace])
  const crossClip = await postTaskRaw(ctx, group, projectB.id, {
    title: '跨项目引用历史',
    templateId: state.template.templateId,
    templateVersion: 1,
    items: [{ itemKey: 'h', label: '历史', binding: { kind: 'history-footage', clipId: state.clip.clipId } }],
  })
  assertGalleryFailure(crossClip, 404, 'HISTORY_NOT_FOUND', [state.clip.title, group.namespace])
  assert.equal((await listClips(ctx, group, state.projectId)).length, 1)
  assert.equal((await listTasks(ctx, group, state.projectId)).length, 1)
}

async function verifyWorkbenchDenied(ctx: PermissionContext): Promise<void> {
  const ic = await galleryGroup(ctx, 'isolation-ic', 'ic')
  assert.equal(ic.workbench, 'ic')
  const response = await ctx.client.request(`${galleryPath(ic)}/entries`, {
    cookie: ic.account.cookie,
  })
  assertGalleryFailure(response, 403, 'GALLERY_WORKBENCH_FORBIDDEN', [ic.namespace])
  assert.equal((response.body as { message: string }).message, '风格图鉴仅属于 CY 工作台')
  const write = await ctx.client.request(`${galleryPath(ic)}/templates`, {
    method: 'POST',
    cookie: ic.account.cookie,
    body: { name: '越界模板', entryId: 'OPUS-001' },
  })
  assertGalleryFailure(write, 403, 'GALLERY_WORKBENCH_FORBIDDEN', [ic.namespace])
}

function viewerGroup(owner: SyntheticGroup, viewer: ActiveAccount): SyntheticGroup {
  return {
    account: viewer,
    workspaceId: owner.workspaceId,
    namespace: owner.namespace,
    workbench: 'cy',
  }
}

async function inviteViewer(ctx: PermissionContext, owner: SyntheticGroup): Promise<SyntheticGroup> {
  const viewer = await createActiveAccount(ctx, 'isolation-viewer@example.test', '图鉴只读成员')
  const invitationId = await inviteMember(
    ctx,
    owner.account.cookie,
    owner.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  return viewerGroup(owner, viewer)
}

async function verifyViewerReads(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: IsolationState,
): Promise<void> {
  assert.ok((await listEntries(ctx, group, {}, group.account.cookie)).length > 0)
  assert.ok((await listTemplates(ctx, group, false, group.account.cookie)).length > 0)
  assert.equal((await listClips(ctx, group, state.projectId, group.account.cookie)).length, 1)
  assert.equal((await listTasks(ctx, group, state.projectId, group.account.cookie)).length, 1)
}

function viewerWriteBodies(state: IsolationState) {
  return {
    entry: entryBody({
      entryKey: 'VIEWER-ENTRY',
      library: 'opus',
      name: '查看者条目',
      family: 'OPUS',
      note: '',
      coverSource: 'source',
      previewSource: 'source',
      authorization: authorized('LIC-VIEWER'),
    }),
    clip: clipBody({ title: '查看者历史', version: 1, authorization: authorized('LIC-VIEWER') }),
    task: {
      title: '查看者任务',
      templateId: state.template.templateId,
      templateVersion: 1,
      items: [{ itemKey: 'a', label: '一', binding: { kind: 'none' } }],
    },
  }
}

async function viewerWriteResponses(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: IsolationState,
  cookie: string,
): Promise<ApiResponse[]> {
  const { entry, clip, task } = viewerWriteBodies(state)
  const templatesPath = `${galleryPath(group)}/templates`
  const clipsPath = `${galleryProjectPath(group, state.projectId)}/history-clips`
  const tasksPath = `${galleryProjectPath(group, state.projectId)}/tasks`
  return Promise.all([
    ctx.client.request(`${galleryPath(group)}/entries`, { method: 'POST', cookie, body: entry }),
    ctx.client.request(templatesPath, {
      method: 'POST',
      cookie,
      body: { name: '查看者模板', entryId: 'OPUS-001' },
    }),
    ctx.client.request(`${templatesPath}/${state.template.templateId}/update`, {
      method: 'POST',
      cookie,
      body: { expectedVersion: 1, entryId: 'OPUS-001' },
    }),
    ctx.client.request(`${templatesPath}/${state.template.templateId}/retire`, {
      method: 'POST',
      cookie,
      body: { expectedVersion: 1 },
    }),
    ctx.client.request(clipsPath, { method: 'POST', cookie, body: clip }),
    ctx.client.request(`${clipsPath}/${state.clip.clipId}/delete`, { method: 'POST', cookie }),
    ctx.client.request(`${clipsPath}/${state.clip.clipId}/restore`, { method: 'POST', cookie }),
    ctx.client.request(tasksPath, { method: 'POST', cookie, body: task }),
  ])
}

async function verifyViewerWritesDenied(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: IsolationState,
): Promise<void> {
  const writes = await viewerWriteResponses(ctx, group, state, group.account.cookie)
  for (const response of writes) {
    assertGalleryFailure(response, 403, 'ROLE_FORBIDDEN', [group.namespace, '查看者模板', '查看者历史'])
    assert.equal((response.body as { message: string }).message, roleForbiddenMessage)
  }
}

async function verifyViewerReadOnly(
  ctx: PermissionContext,
  owner: SyntheticGroup,
  state: IsolationState,
): Promise<void> {
  const viewer = await inviteViewer(ctx, owner)
  await verifyViewerReads(ctx, viewer, state)
  await verifyViewerWritesDenied(ctx, viewer, state)
}

export async function runGalleryIsolationScenario(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<void> {
  const project = await galleryProject(ctx, group, '隔离项目甲')
  const entries = await seedEntries(ctx, group)
  const clip = await createClip(
    ctx,
    group,
    project.id,
    clipBody({ title: '隔离历史', version: 2, authorization: authorized('LIC-ISO-CLIP') }),
  )
  const template = await createTemplate(ctx, group, { name: '隔离模板', entryId: 'OPUS-001' })
  const task = await createTask(ctx, group, project.id, {
    title: '隔离任务',
    templateId: template.templateId,
    templateVersion: 1,
    items: [
      { itemKey: 'ref', label: '图鉴参考', binding: { kind: 'gallery-reference', entryId: 'OPUS-001' } },
      { itemKey: 'hist', label: '历史成片', binding: { kind: 'history-footage', clipId: clip.clipId } },
    ],
  })
  const state: IsolationState = { entries, clip, template, task, projectId: project.id }
  await verifyUnauthenticated(ctx, group, project.id)
  await verifyOtherWorkspaceDenied(ctx, group, state)
  await verifyRotatedNamespace(ctx, group, state)
  await verifyWorkbenchDenied(ctx)
  await verifyCrossProject(ctx, group, state)
  await verifyViewerReadOnly(ctx, group, state)
  await verifyTamperedInputs(ctx, group, state)
  assertNoGalleryLeak(
    await ctx.client.request(`${galleryPath(group)}/entries`, { cookie: group.account.cookie }),
  )
}
