import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  createClip,
  createEntry,
  createTask,
  createTemplate,
  listClips,
  listEntries,
  listTasks,
  readEntry,
  readTaskOk,
  readTemplateOk,
  updateTemplate,
} from './gallery-http-client.mts'
import { authorized, clipBody, entryBody } from './gallery-http-fixtures.mts'
import type {
  GalleryClipView,
  GalleryEntryView,
  GalleryTaskView,
  GalleryTemplateView,
} from './gallery-http-types.mts'

export type RestartState = {
  entries: GalleryEntryView[]
  templateV1: GalleryTemplateView
  templateV2: GalleryTemplateView
  clip: GalleryClipView
  task: GalleryTaskView
}

function restartEntry(key: string, name: string, previewSource: string | null): Record<string, unknown> {
  return entryBody({
    entryKey: key,
    library: 'opus',
    name,
    family: 'OPUS',
    note: '重启持久化合成条目',
    coverSource: previewSource === null ? 'illustration' : 'source',
    previewSource,
    authorization: authorized(`LIC-${key}`),
  })
}

export async function createRestartState(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
): Promise<RestartState> {
  const first = await createEntry(ctx, group, restartEntry('RESTART-001', '重启参考条目', 'source'))
  const second = await createEntry(ctx, group, restartEntry('RESTART-002', '重启示意条目', null))
  const clip = await createClip(
    ctx,
    group,
    projectId,
    clipBody({ title: '重启历史成片', version: 4, authorization: authorized('LIC-RESTART-CLIP') }),
  )
  const templateV1 = await createTemplate(ctx, group, { name: '重启模板', entryId: 'RESTART-001' })
  const task = await createTask(ctx, group, projectId, {
    title: '重启前冻结任务',
    templateId: templateV1.templateId,
    templateVersion: 1,
    items: [
      { itemKey: 'ref', label: '图鉴参考', binding: { kind: 'gallery-reference', entryId: 'RESTART-001' } },
      { itemKey: 'history', label: '历史成片', binding: { kind: 'history-footage', clipId: clip.clipId } },
      { itemKey: 'empty', label: '无绑定', binding: { kind: 'none' } },
    ],
  })
  const update = await updateTemplate(ctx, group, templateV1.templateId, {
    expectedVersion: 1,
    entryId: 'RESTART-002',
  })
  assert.equal(update.status, 200, update.text)
  const templateV2 = (update.body as { template: GalleryTemplateView }).template
  return { entries: [first, second], templateV1, templateV2, clip, task }
}

export async function verifyRestartState(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  state: RestartState,
): Promise<void> {
  const entries = await listEntries(ctx, group)
  assert.equal(entries.length, 2)
  for (const expected of state.entries) {
    const actual = entries.find((entry) => entry.entryId === expected.entryId)
    assert.deepEqual(actual, expected)
    const read = await readEntry(ctx, group, expected.entryId)
    assert.equal(read.status, 200)
    assert.deepEqual((read.body as { entry: GalleryEntryView }).entry, expected)
  }
  const v1 = await readTemplateOk(ctx, group, state.templateV1.templateId, { version: '1' })
  assert.deepEqual(v1, { ...state.templateV1, latestVersion: 2 })
  const v2 = await readTemplateOk(ctx, group, state.templateV1.templateId)
  assert.deepEqual(v2, state.templateV2)
  assert.deepEqual(await listClips(ctx, group, projectId), [state.clip])
  const task = await readTaskOk(ctx, group, projectId, state.task.taskId)
  assert.deepEqual(task, state.task)
  const summaries = await listTasks(ctx, group, projectId)
  const summary = summaries.find((item) => item.taskId === state.task.taskId)
  assert.ok(summary)
  assert.equal(summary.templateVersion, 1)
  assert.equal(summary.templateName, state.templateV1.name)
}
