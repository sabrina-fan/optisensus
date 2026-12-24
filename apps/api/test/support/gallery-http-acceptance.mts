import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertGalleryFailure,
  clipAction,
  createTask,
  createTemplate,
  listTasks,
  listTemplates,
  postTaskRaw,
  readTaskOk,
  readTemplate,
  readTemplateOk,
  retireTemplate,
  updateTemplate,
} from './gallery-http-client.mts'
import { authorized } from './gallery-http-fixtures.mts'
import type { GalleryClipView, GalleryTemplateView } from './gallery-http-types.mts'
import { seedClips, verifyEntryCatalog, type SeededClips } from './gallery-http-catalog.mts'
import { verifyTemplateCatalog } from './gallery-http-templates.mts'

function assertTaskTemplate(
  task: Awaited<ReturnType<typeof createTask>>,
  template: GalleryTemplateView,
): void {
  assert.equal(task.template.templateId, template.templateId)
  assert.equal(task.template.version, template.version)
  assert.equal(task.template.name, template.name)
  assert.equal(task.template.snapshotHash, template.snapshotHash)
  assert.deepEqual(task.template.style, template.style)
  assert.deepEqual(task.template.cover, template.cover)
  assert.deepEqual(task.template.preview, template.preview)
  assert.deepEqual(task.template.authorization, template.authorization)
}

function assertMixedItems(task: Awaited<ReturnType<typeof createTask>>, clips: SeededClips): void {
  assert.deepEqual(
    task.items.map((item) => item.position),
    [0, 1, 2, 3],
  )
  assert.deepEqual(
    task.items.map((item) => item.itemKey),
    ['ref-opus', 'style-local', 'history-a', 'blank'],
  )
  const reference = task.items[0]?.binding
  assert.equal(reference?.kind, 'gallery-reference')
  assert.ok(reference?.kind === 'gallery-reference')
  assert.equal(reference.entryId, 'OPUS-001')
  assert.equal(reference.name, '原库参考样片')
  assert.equal(reference.preview?.source, 'source')
  assert.deepEqual(reference.authorization, authorized('LIC-OPUS-001'))
  const styleBinding = task.items[1]?.binding
  assert.ok(styleBinding?.kind === 'gallery-style')
  assert.equal(styleBinding.entryId, 'LOCAL-PET-HOOK')
  assert.equal(styleBinding.cover.source, 'illustration')
  assert.equal(styleBinding.preview, null)
  const history = task.items[2]?.binding
  assert.ok(history?.kind === 'history-footage')
  assert.equal(history.clipId, clips.ready.clipId)
  assert.equal(history.title, '历史成片甲')
  assert.equal(history.version, 3)
  assert.deepEqual(history.authorization, authorized('LIC-CLIP-A'))
  assert.deepEqual(task.items[3]?.binding, { kind: 'none' })
}

export async function verifyMixedTaskBatch(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  template: GalleryTemplateView,
  clips: SeededClips,
): Promise<Awaited<ReturnType<typeof createTask>>> {
  const task = await createTask(ctx, group, projectId, {
    title: '混批任务一',
    templateId: template.templateId,
    templateVersion: 1,
    items: [
      { itemKey: 'ref-opus', label: '图鉴参考', binding: { kind: 'gallery-reference', entryId: 'OPUS-001' } },
      {
        itemKey: 'style-local',
        label: '示意风格',
        binding: { kind: 'gallery-style', entryId: 'LOCAL-PET-HOOK' },
      },
      {
        itemKey: 'history-a',
        label: '历史成片',
        binding: { kind: 'history-footage', clipId: clips.ready.clipId },
      },
      { itemKey: 'blank', label: '占位', binding: { kind: 'none' } },
    ],
  })
  assert.equal(task.projectId, projectId)
  assert.equal(task.title, '混批任务一')
  assertTaskTemplate(task, template)
  assertMixedItems(task, clips)
  const restored = await readTaskOk(ctx, group, projectId, task.taskId)
  assert.deepEqual(restored, task)
  const summaries = await listTasks(ctx, group, projectId)
  const summary = summaries.find((item) => item.taskId === task.taskId)
  assert.ok(summary)
  assert.equal(summary.title, '混批任务一')
  assert.equal(summary.templateId, template.templateId)
  assert.equal(summary.templateVersion, 1)
  assert.equal(summary.templateName, template.name)
  return task
}

export async function verifyTemplateUpdateFreeze(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  template: GalleryTemplateView,
  oldTask: Awaited<ReturnType<typeof createTask>>,
): Promise<GalleryTemplateView> {
  const response = await updateTemplate(ctx, group, template.templateId, {
    expectedVersion: 1,
    entryId: 'LOCAL-PET-HOOK',
  })
  assert.equal(response.status, 200, response.text)
  const updated = (response.body as { template: GalleryTemplateView }).template
  assert.equal(updated.version, 2)
  assert.equal(updated.latestVersion, 2)
  assert.equal(updated.status, 'active')
  assert.equal(updated.style.entryId, 'LOCAL-PET-HOOK')
  assert.equal(updated.cover.source, 'illustration')
  assert.equal(updated.preview, null)
  assert.deepEqual(updated.authorization, authorized('LIC-LOCAL-001'))
  assert.notEqual(updated.snapshotHash, template.snapshotHash)
  const oldVersion = await readTemplateOk(ctx, group, template.templateId, { version: '1' })
  assert.equal(oldVersion.version, 1)
  assert.equal(oldVersion.snapshotHash, template.snapshotHash)
  assert.equal(oldVersion.style.entryId, 'OPUS-001')
  assert.equal(oldVersion.latestVersion, 2)
  const latest = await readTemplateOk(ctx, group, template.templateId)
  assert.equal(latest.version, 2)
  assert.equal(latest.snapshotHash, updated.snapshotHash)
  const conflict = await updateTemplate(ctx, group, template.templateId, {
    expectedVersion: 1,
    entryId: 'OPUS-001',
  })
  assertGalleryFailure(conflict, 409, 'TEMPLATE_VERSION_CONFLICT')
  const frozenRead = await readTaskOk(ctx, group, projectId, oldTask.taskId)
  assert.deepEqual(frozenRead, oldTask)
  assert.equal(frozenRead.template.version, 1)
  assert.equal(frozenRead.template.snapshotHash, template.snapshotHash)
  const newTask = await createTask(ctx, group, projectId, {
    title: '更新后任务',
    templateId: template.templateId,
    templateVersion: 2,
    items: [
      { itemKey: 'style', label: '新风格', binding: { kind: 'gallery-style', entryId: 'LOCAL-PET-HOOK' } },
    ],
  })
  assert.equal(newTask.template.version, 2)
  assert.equal(newTask.template.snapshotHash, updated.snapshotHash)
  assert.equal(newTask.template.style.entryId, 'LOCAL-PET-HOOK')
  return updated
}

export async function verifyRetiredTemplate(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  template: GalleryTemplateView,
  clips: SeededClips,
): Promise<void> {
  const oldTask = await createTask(ctx, group, projectId, {
    title: '停用前任务',
    templateId: template.templateId,
    templateVersion: 1,
    items: [
      {
        itemKey: 'history',
        label: '历史',
        binding: { kind: 'history-footage', clipId: clips.forDelete.clipId },
      },
    ],
  })
  const response = await retireTemplate(ctx, group, template.templateId, 1)
  assert.equal(response.status, 200, response.text)
  const retired = (response.body as { template: GalleryTemplateView }).template
  assert.equal(retired.status, 'retired')
  assert.equal(retired.latestVersion, 1)
  assert.equal(retired.version, 1)
  assert.equal(retired.style.entryId, 'LOCAL-PET-HOOK')
  const activeList = await listTemplates(ctx, group)
  assert.ok(!activeList.some((item) => item.templateId === template.templateId))
  const allList = await listTemplates(ctx, group, true)
  assert.equal(allList.find((item) => item.templateId === template.templateId)?.status, 'retired')
  const historical = await readTemplateOk(ctx, group, template.templateId)
  assert.equal(historical.status, 'retired')
  assert.equal(historical.version, 1)
  const newRun = await readTemplate(ctx, group, template.templateId, { purpose: 'new-run' })
  assertGalleryFailure(newRun, 409, 'TEMPLATE_RETIRED')
  const denied = await postTaskRaw(ctx, group, projectId, {
    title: '停用后任务',
    templateId: template.templateId,
    templateVersion: 1,
    items: [{ itemKey: 'a', label: '一', binding: { kind: 'none' } }],
  })
  assertGalleryFailure(denied, 409, 'TEMPLATE_RETIRED')
  const oldRead = await readTaskOk(ctx, group, projectId, oldTask.taskId)
  assert.deepEqual(oldRead, oldTask)
}

type HistoryTaskSpec = {
  templateId: string
  title: string
  label: string
  clipId: string
}

function historyTaskPayload(spec: HistoryTaskSpec) {
  return {
    title: spec.title,
    templateId: spec.templateId,
    templateVersion: 1,
    items: [
      {
        itemKey: 'history',
        label: spec.label,
        binding: { kind: 'history-footage', clipId: spec.clipId },
      },
    ],
  }
}

async function createHistoryTask(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  spec: HistoryTaskSpec,
) {
  return createTask(ctx, group, projectId, historyTaskPayload(spec))
}

export async function verifyClipDeleteAndRestore(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  clips: SeededClips,
): Promise<void> {
  const template = await createTemplate(ctx, group, {
    name: '历史任务模板',
    entryId: 'LOCAL-PET-HOOK',
  })
  const frozenTask = await createHistoryTask(ctx, group, projectId, {
    templateId: template.templateId,
    title: '删除前引用任务',
    label: '待删历史',
    clipId: clips.forDelete.clipId,
  })
  const deleted = await clipAction(ctx, group, projectId, clips.forDelete.clipId, 'delete')
  assert.equal(deleted.status, 200, deleted.text)
  const deletedClip = (deleted.body as { clip: GalleryClipView }).clip
  assert.equal(deletedClip.status, 'deleted')
  assert.equal(deletedClip.referenceAllowed, false)
  const denied = await postTaskRaw(
    ctx,
    group,
    projectId,
    historyTaskPayload({
      templateId: frozenTask.template.templateId,
      title: '已删成片任务',
      label: '已删历史',
      clipId: clips.forDelete.clipId,
    }),
  )
  assertGalleryFailure(denied, 409, 'HISTORY_FOOTAGE_DELETED')
  assert.equal(
    (denied.body as { message: string }).message,
    '该成片已从历史列表删除，请恢复后再使用，或选择其他参考片',
  )
  const stillFrozen = await readTaskOk(ctx, group, projectId, frozenTask.taskId)
  assert.deepEqual(stillFrozen, frozenTask)
  const restored = await clipAction(ctx, group, projectId, clips.forDelete.clipId, 'restore')
  assert.equal(restored.status, 200, restored.text)
  const restoredClip = (restored.body as { clip: GalleryClipView }).clip
  assert.equal(restoredClip.status, 'ready')
  assert.equal(restoredClip.referenceAllowed, true)
  const allowed = await createHistoryTask(ctx, group, projectId, {
    templateId: frozenTask.template.templateId,
    title: '恢复后任务',
    label: '恢复历史',
    clipId: clips.forDelete.clipId,
  })
  assert.equal(allowed.items[0]?.binding.kind, 'history-footage')
}

export async function runGalleryAcceptanceScenario(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
): Promise<void> {
  const entries = await verifyEntryCatalog(ctx, group)
  const clips = await seedClips(ctx, group, projectId)
  const templates = await verifyTemplateCatalog(ctx, group)
  const task = await verifyMixedTaskBatch(ctx, group, projectId, templates.reference, clips)
  await verifyTemplateUpdateFreeze(ctx, group, projectId, templates.reference, task)
  await verifyRetiredTemplate(ctx, group, projectId, templates.illustrated, clips)
  await verifyClipDeleteAndRestore(ctx, group, projectId, clips)
  assert.ok(entries['OPUS-001'])
}
