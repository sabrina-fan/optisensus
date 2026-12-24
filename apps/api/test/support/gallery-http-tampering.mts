import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertGalleryFailure,
  galleryPath,
  galleryProjectPath,
  listClips,
  listEntries,
  listTasks,
  listTemplates,
  readEntry,
} from './gallery-http-client.mts'
import { authorized, clipBody, entryBody, type SeededEntries } from './gallery-http-fixtures.mts'
import type {
  GalleryClipView,
  GalleryEntryView,
  GalleryTaskView,
  GalleryTemplateView,
} from './gallery-http-types.mts'

export type GalleryIsolationState = {
  entries: SeededEntries
  clip: GalleryClipView
  template: GalleryTemplateView
  task: GalleryTaskView
  projectId: string
}

async function raw(
  ctx: PermissionContext,
  path: string,
  method: string,
  cookie: string,
  body: unknown,
): Promise<ApiResponse> {
  return ctx.client.request(path, { method, cookie, body: body as Record<string, unknown> })
}

type TamperCase = { path: string; body: unknown }

function entryTamperCases(
  entryPath: string,
  group: SyntheticGroup,
  validEntry: Record<string, unknown>,
): TamperCase[] {
  return [
    { path: entryPath, body: { ...validEntry, ownerNamespace: group.namespace } },
    { path: entryPath, body: { ...validEntry, workspaceId: group.workspaceId } },
    { path: entryPath, body: { ...validEntry, workbench: 'cy' } },
    { path: entryPath, body: { ...validEntry, createdByUserId: 'user-forged' } },
    {
      path: entryPath,
      body: { ...validEntry, authorization: { status: 'authorized', scope: '缺证', licenseId: null } },
    },
    { path: entryPath, body: { ...validEntry, coverSource: 'unknown' } },
    { path: entryPath, body: { ...validEntry, entryKey: 'bad key' } },
    { path: entryPath, body: { ...validEntry, previewSource: 'unknown' } },
  ]
}

function templateTamperCases(templatePath: string, group: SyntheticGroup): TamperCase[] {
  return [
    {
      path: templatePath,
      body: { name: '篡改模板', entryId: 'OPUS-001', workspaceId: group.workspaceId },
    },
    {
      path: templatePath,
      body: { name: '双源模板', entryId: 'OPUS-001', style: { library: 'opus', kind: 'style', name: 'x' } },
    },
    { path: templatePath, body: { entryId: 'OPUS-001' } },
  ]
}

function clipTamperCases(
  clipPath: string,
  group: SyntheticGroup,
  validClip: Record<string, unknown>,
): TamperCase[] {
  return [
    { path: clipPath, body: { ...validClip, ownerNamespace: group.namespace } },
    { path: clipPath, body: { ...validClip, version: 0 } },
    { path: clipPath, body: { ...validClip, title: '   ' } },
    { path: clipPath, body: { ...validClip, authorization: { status: 'bad', scope: 'x' } } },
  ]
}

function taskTamperCases(taskPath: string, validTask: Record<string, unknown>): TamperCase[] {
  return [
    { path: taskPath, body: { ...validTask, role: 'owner' } },
    {
      path: taskPath,
      body: {
        ...validTask,
        items: [
          { itemKey: 'a', label: '一', binding: { kind: 'none' } },
          { itemKey: 'a', label: '二', binding: { kind: 'none' } },
        ],
      },
    },
    { path: taskPath, body: { ...validTask, items: [] } },
    { path: taskPath, body: { ...validTask, templateVersion: '1' } },
    {
      path: taskPath,
      body: {
        ...validTask,
        items: [{ itemKey: 'a', label: '一', binding: { kind: 'none', entryId: 'OPUS-001' } }],
      },
    },
    {
      path: taskPath,
      body: { ...validTask, items: [{ itemKey: 'a', label: '一', binding: { kind: 'unknown' } }] },
    },
  ]
}

function tamperedBodies(group: SyntheticGroup, state: GalleryIsolationState): TamperCase[] {
  const entryPath = `${galleryPath(group)}/entries`
  const templatePath = `${galleryPath(group)}/templates`
  const clipPath = `${galleryProjectPath(group, state.projectId)}/history-clips`
  const taskPath = `${galleryProjectPath(group, state.projectId)}/tasks`
  const validEntry = entryBody({
    entryKey: 'TAMPER-001',
    library: 'opus',
    name: '篡改条目',
    family: 'OPUS',
    note: '',
    coverSource: 'source',
    previewSource: 'source',
    authorization: authorized('LIC-TAMPER'),
  })
  const validClip = clipBody({ title: '篡改历史', version: 1, authorization: authorized('LIC-T') })
  const validTask = {
    title: '篡改任务',
    templateId: state.template.templateId,
    templateVersion: 1,
    items: [{ itemKey: 'a', label: '一', binding: { kind: 'none' } }],
  }
  return [
    ...entryTamperCases(entryPath, group, validEntry),
    ...templateTamperCases(templatePath, group),
    ...clipTamperCases(clipPath, group, validClip),
    ...taskTamperCases(taskPath, validTask),
  ]
}

async function verifyTamperedBodies(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: GalleryIsolationState,
): Promise<void> {
  for (const item of tamperedBodies(group, state)) {
    const response = await raw(ctx, item.path, 'POST', group.account.cookie, item.body)
    assertGalleryFailure(response, 400, 'INVALID_GALLERY_INPUT', [group.namespace])
  }
}

async function verifyQueryAndUpdateRejections(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: GalleryIsolationState,
): Promise<void> {
  const cookie = group.account.cookie
  const templatePath = `${galleryPath(group)}/templates`
  const requests: ApiResponse[] = await Promise.all([
    ctx.client.request(`${galleryPath(group)}/entries?mode=all&ownerNamespace=${group.namespace}`, {
      cookie,
    }),
    ctx.client.request(`${galleryPath(group)}/entries?mode=unknown`, { cookie }),
    ctx.client.request(`${templatePath}?includeRetired=yes`, { cookie }),
    ctx.client.request(`${templatePath}/${state.template.templateId}?purpose=other`, { cookie }),
    ctx.client.request(`${templatePath}/${state.template.templateId}?version=0`, { cookie }),
    raw(ctx, `${templatePath}/${state.template.templateId}/update`, 'POST', cookie, {
      expectedVersion: '1',
      entryId: 'OPUS-001',
    }),
    raw(ctx, `${templatePath}/${state.template.templateId}/retire`, 'POST', cookie, { expectedVersion: 0 }),
  ])
  for (const response of requests) {
    assertGalleryFailure(response, 400, 'INVALID_GALLERY_INPUT', [group.namespace])
  }
}

async function verifyStateUnchanged(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: GalleryIsolationState,
): Promise<void> {
  const entry = await readEntry(ctx, group, 'OPUS-001')
  assert.equal(entry.status, 200)
  assert.deepEqual((entry.body as { entry: GalleryEntryView }).entry, state.entries['OPUS-001'])
  assert.equal((await listEntries(ctx, group)).length, 7)
  const templates = await listTemplates(ctx, group, true)
  assert.equal(templates.length, 1)
  assert.deepEqual(templates[0], state.template)
  assert.equal((await listClips(ctx, group, state.projectId)).length, 1)
  const tasks = await listTasks(ctx, group, state.projectId)
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0]?.taskId, state.task.taskId)
}

export async function verifyTamperedInputs(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: GalleryIsolationState,
): Promise<void> {
  await verifyTamperedBodies(ctx, group, state)
  await verifyQueryAndUpdateRejections(ctx, group, state)
  await verifyStateUnchanged(ctx, group, state)
}
