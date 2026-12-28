import { expect, type Page } from '@playwright/test'
import { openIcCanvasTool } from './panel-navigation.mts'
import {
  assertDetailItem,
  clipCard,
  createTaskViaUi,
  entryCard,
  expectNotice,
  galleryScreenshot,
  loginAndOpenGallery,
  openTaskViaUi,
  templateCard,
  taskDetail,
  taskRow,
} from './gallery-web-flow.mts'
import type { GalleryWebContext } from './gallery-web-fixtures.mts'
import { permissionEmails } from './permissions-web-fixtures.mts'
import { setTaskForm } from './gallery-web-flow.mts'

async function verifyDeniedReferences(page: Page, context: GalleryWebContext): Promise<void> {
  const template = templateCard(page, context.fixtures.multi.template.templateId)
  await expect(template).toHaveAttribute('data-version', '1')
  await expect(page.getByTestId('gallery-task-template')).toHaveValue(
    context.fixtures.multi.template.templateId,
  )
  await setTaskForm(page, '未授权拒绝任务', [
    { kind: 'gallery-reference', sourceId: 'UNAUTHORIZED-001' },
    { kind: 'none' },
  ])
  await page.getByTestId('gallery-task-create').click()
  await expectNotice(page, 'error', '该图鉴条目未授权或授权已过期，不能引用。')
  await expect(page.getByTestId('gallery-task')).toHaveCount(0)
  await page.getByTestId('gallery-task-item-source-0').selectOption('LOCAL-PET-HOOK')
  await page.getByTestId('gallery-task-create').click()
  await expectNotice(page, 'error', '此条目没有可用的原库参考片，本地演示不能代替原库风格。')
  await expect(page.getByTestId('gallery-task')).toHaveCount(0)
  await expect(entryCard(page, 'LOCAL-PET-HOOK')).toHaveAttribute('data-reference-allowed', 'false')
  await galleryScreenshot(page, 'gallery-unauthorized-reject.png')
}

async function verifyRecoveryAndRetire(page: Page, context: GalleryWebContext): Promise<void> {
  const taskId = await createTaskViaUi(page, '拒绝后恢复任务', [
    { kind: 'gallery-reference', sourceId: 'OPUS-001' },
    { kind: 'history-footage', sourceId: context.fixtures.multi.clip.clipId },
  ])
  await expect(taskDetail(page)).toHaveAttribute('data-template-version', '1')
  await assertDetailItem(page, 'item-1', 'gallery-reference', 'OPUS-001', '原库参考样片（OPUS-001）')
  await assertDetailItem(
    page,
    'item-2',
    'history-footage',
    context.fixtures.multi.clip.clipId,
    '历史成片 · 历史成片甲 · 版本 2',
  )
  await galleryScreenshot(page, 'gallery-rejection-recovery.png')
  await page.getByTestId('gallery-template-retire').click()
  await expectNotice(page, 'success', '模板已停用')
  await expect(templateCard(page, context.fixtures.multi.template.templateId)).toHaveAttribute(
    'data-status',
    'retired',
  )
  await page.getByTestId('gallery-task-create').click()
  await expectNotice(page, 'error', '模板已停用')
  await expect(page.getByTestId('gallery-task')).toHaveCount(1)
  await expect(taskRow(page, taskId)).toHaveAttribute('data-template-version', '1')
}

export async function verifyGalleryRejections(page: Page, context: GalleryWebContext): Promise<void> {
  await loginAndOpenGallery(
    page,
    context.services,
    permissionEmails.multi,
    context.fixtures.multi.workspaceId,
    context.fixtures.multi.projectId,
  )
  await verifyDeniedReferences(page, context)
  await verifyRecoveryAndRetire(page, context)
  await openIcCanvasTool(page, context.services.webBase, context.fixtures.multi.workspaceId, '交付归档')
  await expect(page.getByTestId('gallery-panel')).toHaveCount(0)
  await expect(page.getByTestId('delivery-panel')).toBeVisible()
}

export async function verifyGalleryViewerReadOnly(page: Page, context: GalleryWebContext): Promise<void> {
  await loginAndOpenGallery(
    page,
    context.services,
    context.fixtures.multi.viewerEmail,
    context.fixtures.multi.workspaceId,
    context.fixtures.multi.projectId,
  )
  await expect(page.getByTestId('gallery-readonly-note')).toBeVisible()
  await expect(page.getByTestId('gallery-entry')).toHaveCount(7)
  await expect(templateCard(page, context.fixtures.multi.template.templateId)).toHaveAttribute(
    'data-status',
    'retired',
  )
  await expect(page.getByTestId('gallery-clip-delete')).toBeDisabled()
  await expect(page.getByTestId('gallery-template-create')).toBeDisabled()
  await expect(page.getByTestId('gallery-template-update')).toBeDisabled()
  await expect(page.getByTestId('gallery-template-retire')).toBeDisabled()
  await expect(page.getByTestId('gallery-task-create')).toBeDisabled()
  const task = page.getByTestId('gallery-task').first()
  const taskId = await task.getAttribute('data-task-id')
  if (taskId) await openTaskViaUi(page, taskId)
  await expect(taskDetail(page)).toHaveAttribute('data-template-version', '1')
  await expect(clipCard(page, context.fixtures.multi.clip.clipId)).toHaveAttribute('data-status', 'ready')
  await galleryScreenshot(page, 'gallery-viewer-readonly.png')
}
