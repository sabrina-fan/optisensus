import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  assertDetailItem,
  clipCard,
  createTaskViaUi,
  createTemplateViaUi,
  entryCard,
  expectNotice,
  galleryScreenshot,
  loginAndOpenGallery,
  openTaskViaUi,
  setTaskForm,
  taskDetail,
  taskRow,
  templateCard,
} from './gallery-web-flow.mts'
import type { GalleryWebContext } from './gallery-web-fixtures.mts'
import { permissionEmails } from './permissions-web-fixtures.mts'

async function verifyEntryCards(page: Page): Promise<void> {
  const opus = entryCard(page, 'OPUS-001')
  await expect(opus).toHaveAttribute('data-reference-allowed', 'true')
  await expect(opus).toHaveAttribute('data-style-bindable', 'true')
  await expect(opus.getByTestId('gallery-cover-label')).toContainText('原库封面')
  await expect(opus.getByTestId('gallery-preview-label')).toContainText('原库样片')
  await expect(opus.getByTestId('gallery-entry-state')).toContainText('可引用为参考片')
  const local = entryCard(page, 'LOCAL-PET-HOOK')
  await expect(local).toHaveAttribute('data-reference-allowed', 'false')
  await expect(local).toHaveAttribute('data-style-bindable', 'true')
  await expect(local.getByTestId('gallery-cover-label')).toContainText('示意封面')
  await expect(local.getByTestId('gallery-preview-label')).toContainText('无可用样片')
  await expect(local.getByTestId('gallery-entry-state')).toContainText('不可作参考片 · 仅可绑定风格')
  for (const [entryId, label] of [
    ['ADAPTED-001', '旧版近似演示'],
    ['HUB-EXAMPLE', '本地演示'],
  ] as const) {
    const card = entryCard(page, entryId)
    await expect(card).toHaveAttribute('data-reference-allowed', 'false')
    await expect(card).toHaveAttribute('data-style-bindable', 'true')
    await expect(card.getByTestId('gallery-preview-label')).toContainText(label)
  }
  const unauthorizedCard = entryCard(page, 'UNAUTHORIZED-001')
  await expect(unauthorizedCard).toHaveAttribute('data-style-bindable', 'false')
  await expect(unauthorizedCard.getByTestId('gallery-entry-state')).toContainText('不可引用')
  await expect(unauthorizedCard.getByTestId('gallery-entry-auth')).toContainText('未授权')
  const expiredCard = entryCard(page, 'EXPIRED-001')
  await expect(expiredCard).toHaveAttribute('data-reference-allowed', 'false')
  await expect(expiredCard.getByTestId('gallery-entry-auth')).toContainText('授权已过期')
}

async function verifyCatalogFilters(page: Page): Promise<void> {
  await page.getByTestId('gallery-mode-select').selectOption('reference')
  await expect(page.getByTestId('gallery-entry')).toHaveCount(2)
  await page.getByTestId('gallery-mode-select').selectOption('style')
  await expect(page.getByTestId('gallery-entry')).toHaveCount(5)
  await page.getByTestId('gallery-library-select').selectOption('opus')
  await expect(page.getByTestId('gallery-entry')).toHaveCount(2)
  await page.getByTestId('gallery-mode-select').selectOption('all')
  await page.getByTestId('gallery-library-select').selectOption('')
  await expect(page.getByTestId('gallery-entry')).toHaveCount(7)
}

async function verifyMixedTask(page: Page, clipId: string): Promise<{ templateId: string; taskId: string }> {
  const templateId = await createTemplateViaUi(page, '合成授权风格模板', 'OPUS-001')
  const template = templateCard(page, templateId)
  await expect(template).toHaveAttribute('data-version', '1')
  await expect(template).toHaveAttribute('data-status', 'active')
  await expect(template.getByTestId('gallery-template-version')).toContainText('版本 1')
  await expect(template.getByTestId('gallery-template-cover')).toContainText('原库封面')
  await expect(template.getByTestId('gallery-template-preview')).toContainText('原库样片')
  await expect(template.getByTestId('gallery-template-auth')).toContainText('LIC-OPUS-001')
  await expectNotice(page, 'success', '固定版本 1')
  await expect(page.getByTestId('gallery-task-template')).toHaveValue(templateId)
  await expect(page.getByTestId('gallery-task-template-version')).toContainText('模板版本 1')
  const taskId = await createTaskViaUi(page, '混批图鉴与历史任务', [
    { kind: 'gallery-reference', sourceId: 'OPUS-001' },
    { kind: 'history-footage', sourceId: clipId },
  ])
  await expect(taskDetail(page)).toHaveAttribute('data-template-version', '1')
  await expect(taskDetail(page).getByTestId('gallery-task-detail-template')).toContainText('版本 1')
  await expect(taskDetail(page).getByTestId('gallery-task-detail-style')).toContainText('原库参考样片')
  await assertDetailItem(page, 'item-1', 'gallery-reference', 'OPUS-001', '原库参考样片（OPUS-001）')
  await assertDetailItem(page, 'item-2', 'history-footage', clipId, '历史成片 · 历史成片甲 · 版本 2')
  await expect(taskRow(page, taskId)).toHaveAttribute('data-template-version', '1')
  return { templateId, taskId }
}

async function verifyTemplateUpdateFreeze(
  page: Page,
  clipId: string,
  first: { templateId: string; taskId: string },
): Promise<void> {
  await page.getByTestId('gallery-template-update-entry').selectOption('OPUS-002')
  await page.getByTestId('gallery-template-update').click()
  await expectNotice(page, 'success', '已更新到版本 2')
  const template = templateCard(page, first.templateId)
  await expect(template).toHaveAttribute('data-version', '2')
  await expect(template).toHaveAttribute('data-latest-version', '2')
  await expect(template.getByTestId('gallery-template-style')).toContainText('合成夏日风格')
  await expect(template.getByTestId('gallery-template-preview')).toContainText('原生渲染样片')
  await expect(page.getByTestId('gallery-task-template-version')).toContainText('模板版本 2')
  const secondTaskId = await createTaskViaUi(page, '更新后模板任务', [
    { kind: 'gallery-style', sourceId: 'OPUS-002' },
    { kind: 'history-footage', sourceId: clipId },
  ])
  await expect(taskDetail(page)).toHaveAttribute('data-template-version', '2')
  await expect(taskDetail(page).getByTestId('gallery-task-detail-style')).toContainText('合成夏日风格')
  await expect(page.getByTestId('gallery-task')).toHaveCount(2)
  await openTaskViaUi(page, first.taskId)
  await expect(taskDetail(page)).toHaveAttribute('data-template-version', '1')
  await expect(taskDetail(page).getByTestId('gallery-task-detail-style')).toContainText('原库参考样片')
  await assertDetailItem(page, 'item-1', 'gallery-reference', 'OPUS-001', '原库参考样片（OPUS-001）')
  await expect(template).toHaveAttribute('data-version', '2')
  assert.ok(secondTaskId.length > 0)
  await galleryScreenshot(page, 'template-update-freeze.png')
}

async function verifyHistoryDeleteRejected(
  page: Page,
  clipId: string,
  baselineTaskCount: number,
): Promise<void> {
  const card = clipCard(page, clipId)
  await card.getByTestId('gallery-clip-delete').click()
  await expect(card).toHaveAttribute('data-status', 'deleted')
  await expect(card.getByTestId('gallery-clip-state')).toContainText('已删除')
  await expectNotice(page, 'info', '新建任务不可引用')
  await setTaskForm(page, '已删成片拒绝任务', [
    { kind: 'gallery-reference', sourceId: 'OPUS-002' },
    { kind: 'history-footage', sourceId: clipId },
  ])
  await page.getByTestId('gallery-task-create').click()
  await expectNotice(page, 'error', '该成片已从历史列表删除，请恢复后再使用，或选择其他参考片')
  await expect(page.getByTestId('gallery-task')).toHaveCount(baselineTaskCount)
  await galleryScreenshot(page, 'history-delete-rejected.png')
}

async function verifyHistoryRestore(page: Page, clipId: string, baselineTaskCount: number): Promise<void> {
  const card = clipCard(page, clipId)
  await card.getByTestId('gallery-clip-restore').click()
  await expect(card).toHaveAttribute('data-status', 'ready')
  await expect(card.getByTestId('gallery-clip-state')).toContainText('可作历史成片参考')
  await expectNotice(page, 'success', '恢复')
  await createTaskViaUi(page, '恢复后成片任务', [
    { kind: 'gallery-reference', sourceId: 'OPUS-002' },
    { kind: 'history-footage', sourceId: clipId },
  ])
  await expect(taskDetail(page)).toHaveAttribute('data-template-version', '2')
  await assertDetailItem(page, 'item-2', 'history-footage', clipId, '历史成片 · 历史成片甲 · 版本 2')
  await expect(page.getByTestId('gallery-task')).toHaveCount(baselineTaskCount + 1)
  await galleryScreenshot(page, 'history-delete-restore.png')
}

export async function verifyGalleryAcceptance(page: Page, context: GalleryWebContext): Promise<void> {
  await loginAndOpenGallery(
    page,
    context.services,
    permissionEmails.cy,
    context.fixtures.cy.workspaceId,
    context.fixtures.cy.projectId,
  )
  await verifyEntryCards(page)
  await galleryScreenshot(page, 'gallery-overview.png')
  await verifyCatalogFilters(page)
  const first = await verifyMixedTask(page, context.fixtures.cy.clip.clipId)
  await galleryScreenshot(page, 'gallery-mixed-batch.png')
  await verifyTemplateUpdateFreeze(page, context.fixtures.cy.clip.clipId, first)
  await verifyHistoryDeleteRejected(page, context.fixtures.cy.clip.clipId, 2)
  await verifyHistoryRestore(page, context.fixtures.cy.clip.clipId, 2)
}
