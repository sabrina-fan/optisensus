import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { selectIcCanvasTool } from './panel-navigation.mts'
import {
  acceptInvitation,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
} from './permissions-web-api.mts'

export type PromptWebFixtures = {
  workspaceId: string
  ownerEmail: string
  viewerEmail: string
}

const oldText = '湖边晨雾，柔光摄影，晨光穿过树梢。'
const newText = '湖边晨雾，改为竖向构图。'

export async function setupPromptWorkspace(
  apiBase: string,
  ownerEmail: string,
  viewerEmail: string,
): Promise<PromptWebFixtures> {
  const owner = await createSessionAccount(apiBase, ownerEmail, 'IC009 提示词所有者')
  const viewer = await createSessionAccount(apiBase, viewerEmail, 'IC009 提示词只读')
  const workspaceId = await createWorkspace(apiBase, owner.email, 'IC-009 提示词工作空间')
  await grantEntitlement(apiBase, owner.cookie, workspaceId, 'ic')
  const invitationId = await inviteMember(apiBase, owner.cookie, workspaceId, viewer.email, 'viewer')
  await acceptInvitation(apiBase, viewer.cookie, invitationId)
  return { workspaceId, ownerEmail: owner.email, viewerEmail: viewer.email }
}

function promptItem(page: Page, title: string) {
  return page.getByTestId('prompt-item').filter({ hasText: title })
}

function referenceItem(page: Page, text: string) {
  return page.getByTestId('prompt-reference-item').filter({ hasText: text })
}

async function createCategoryViaUi(page: Page, code: string, name: string): Promise<void> {
  await page.getByTestId('prompt-category-code').fill(code)
  await page.getByTestId('prompt-category-name').fill(name)
  await page.getByTestId('prompt-category-create').click()
  await expect(page.locator(`[data-testid="prompt-category-item"][data-code="${code}"]`)).toBeVisible()
  await expect(page.getByTestId('prompt-notice')).toContainText(`已创建分类：${name}`)
  await expect(page.getByTestId('prompt-category-code')).toHaveValue('')
  await expect(page.getByTestId('prompt-category-name')).toHaveValue('')
}

async function createPromptViaUi(
  page: Page,
  input: { title: string; category: string; text: string; tags: string },
): Promise<void> {
  await page.getByTestId('prompt-form-title').fill(input.title)
  await page.getByTestId('prompt-form-category').selectOption(input.category)
  await page.getByTestId('prompt-form-text').fill(input.text)
  await page.getByTestId('prompt-form-tags').fill(input.tags)
  await page.getByTestId('prompt-form-submit').click()
  await expect(promptItem(page, input.title)).toBeVisible()
  await expect(page.getByTestId('prompt-notice')).toContainText(`已创建提示词：${input.title}`)
  await expect(page.getByTestId('prompt-form-title')).toHaveValue('')
}

async function verifySearchAndFilters(page: Page): Promise<void> {
  await page.getByTestId('prompt-search-keyword').fill('晨雾')
  await page.getByTestId('prompt-search-submit').click()
  await expect(page.getByTestId('prompt-item')).toHaveCount(1)
  await expect(promptItem(page, '晨雾公园')).toBeVisible()
  await page.getByTestId('prompt-search-clear').click()
  await expect(page.getByTestId('prompt-item')).toHaveCount(3)

  const sunriseTag = page.locator('[data-testid="prompt-tag-option"][data-tag="日出"]')
  await sunriseTag.click()
  await expect(page.getByTestId('prompt-item')).toHaveCount(2)
  await sunriseTag.click()
  await expect(page.getByTestId('prompt-item')).toHaveCount(3)

  await page.locator('[data-testid="prompt-category-filter"][data-code="scene"]').click()
  await expect(page.getByTestId('prompt-item')).toHaveCount(2)
  await page.getByTestId('prompt-category-all').click()
  await expect(page.getByTestId('prompt-item')).toHaveCount(3)

  const portraitRow = page.locator('[data-testid="prompt-category-item"][data-code="portrait"]')
  await portraitRow.getByTestId('prompt-category-toggle').click()
  await expect(portraitRow).toHaveAttribute('data-enabled', 'false')
  await expect(page.getByTestId('prompt-item')).toHaveCount(2)
  await portraitRow.getByTestId('prompt-category-toggle').click()
  await expect(portraitRow).toHaveAttribute('data-enabled', 'true')
  await expect(page.getByTestId('prompt-item')).toHaveCount(3)
}

async function verifyCategoriesAndPrompts(page: Page): Promise<void> {
  await createCategoryViaUi(page, 'scene', '场景')
  await createCategoryViaUi(page, 'portrait', '人像')
  await createPromptViaUi(page, {
    title: '晨雾公园',
    category: 'scene',
    text: oldText,
    tags: '公园, 晨雾',
  })
  await expect(page.getByTestId('prompt-gen-target')).toContainText('晨雾公园（v1）')
  await createPromptViaUi(page, {
    title: '雪山日出',
    category: 'scene',
    text: 'golden light over snow mountain',
    tags: '雪山, 日出',
  })
  await createPromptViaUi(page, {
    title: '人像柔光',
    category: 'portrait',
    text: 'soft portrait light',
    tags: '柔光, 日出',
  })
  await expect(page.getByTestId('prompt-item')).toHaveCount(3)
  await verifySearchAndFilters(page)
}

async function createReferenceViaUi(
  page: Page,
  input: { model: string; aspect: string; count: string; seed: string },
): Promise<void> {
  await page.getByTestId('prompt-gen-model').fill(input.model)
  await page.getByTestId('prompt-gen-aspect').selectOption(input.aspect)
  await page.getByTestId('prompt-gen-count').fill(input.count)
  await page.getByTestId('prompt-gen-seed').fill(input.seed)
  await page.getByTestId('prompt-gen-create').click()
  await expect(page.getByTestId('prompt-notice')).toContainText('已保存生成快照：pref_')
}

async function verifyOldReadback(page: Page): Promise<void> {
  const readback = page.getByTestId('prompt-reference-readback')
  await expect(readback).toBeVisible()
  await expect(page.getByTestId('prompt-reference-readback-text')).toHaveText(oldText)
  const parameters = page.getByTestId('prompt-reference-readback-parameters')
  await expect(parameters).toContainText('"model": "synthetic-image-v1"')
  await expect(parameters).toContainText('"aspectRatio": "16:9"')
  await expect(parameters).toContainText('"count": 2')
  await expect(parameters).toContainText('"seed": 42')
}

async function verifyGenerationSnapshot(page: Page): Promise<void> {
  await promptItem(page, '晨雾公园').getByTestId('prompt-select').click()
  await expect(page.getByTestId('prompt-gen-target')).toContainText('晨雾公园（v1）')
  await createReferenceViaUi(page, {
    model: 'synthetic-image-v1',
    aspect: '16:9',
    count: '2',
    seed: '42',
  })
  await expect(page.getByTestId('prompt-reference-item')).toHaveCount(1)
  await verifyOldReadback(page)

  await promptItem(page, '晨雾公园').getByTestId('prompt-edit').click()
  await expect(page.getByTestId('prompt-form-mode')).toHaveText('编辑提示词（v1）')
  await page.getByTestId('prompt-form-text').fill(newText)
  await page.getByTestId('prompt-form-submit').click()
  await expect(page.getByTestId('prompt-notice')).toContainText('已更新提示词：晨雾公园（版本 2）')
  await expect(page.getByTestId('prompt-form-mode')).toHaveText('新建提示词')
  await expect(promptItem(page, '晨雾公园')).toHaveAttribute('data-version', '2')
  await verifyOldReadback(page)

  await createReferenceViaUi(page, {
    model: 'synthetic-image-v2',
    aspect: '1:1',
    count: '1',
    seed: '7',
  })
  await expect(page.getByTestId('prompt-reference-item')).toHaveCount(2)
  await expect(page.getByTestId('prompt-reference-readback-text')).toHaveText(newText)
  await expect(page.getByTestId('prompt-reference-readback-parameters')).toContainText(
    '"model": "synthetic-image-v2"',
  )
}

async function readSavedReference(page: Page, text: string): Promise<void> {
  await referenceItem(page, text).getByTestId('prompt-reference-read').click()
  await expect(page.getByTestId('prompt-notice')).toContainText('已读回生成快照：pref_')
}

async function verifyDeleteKeepsSnapshot(page: Page): Promise<void> {
  await promptItem(page, '晨雾公园').getByTestId('prompt-delete').click()
  await expect(page.getByTestId('prompt-notice')).toContainText('已删除提示词：晨雾公园')
  await expect(page.getByTestId('prompt-item')).toHaveCount(2)
  await expect(promptItem(page, '晨雾公园')).toHaveCount(0)
  await expect(page.getByTestId('prompt-reference-item')).toHaveCount(2)

  await readSavedReference(page, oldText)
  await verifyOldReadback(page)
  await readSavedReference(page, newText)
  await expect(page.getByTestId('prompt-reference-readback-text')).toHaveText(newText)
  await expect(page.getByTestId('prompt-reference-readback-parameters')).toContainText(
    '"model": "synthetic-image-v2"',
  )
}

async function verifyReloadPersists(page: Page, evidenceDir: string): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('board')).toBeVisible({ timeout: 20_000 })
  await selectIcCanvasTool(page, '提示词库')
  await expect(page.getByTestId('prompt-category-item')).toHaveCount(2)
  await expect(page.getByTestId('prompt-item')).toHaveCount(2)
  await expect(promptItem(page, '晨雾公园')).toHaveCount(0)
  await expect(page.getByTestId('prompt-reference-item')).toHaveCount(2)
  await readSavedReference(page, oldText)
  await verifyOldReadback(page)
  await mkdir(evidenceDir, { recursive: true })
  await page.getByTestId('prompt-panel').screenshot({
    path: resolve(evidenceDir, 'prompts-panel.png'),
  })
  await page.getByTestId('prompt-reference-readback').screenshot({
    path: resolve(evidenceDir, 'prompts-readback.png'),
  })
}

export async function verifyPromptLibraryFlow(page: Page, evidenceDir: string): Promise<void> {
  await verifyCategoriesAndPrompts(page)
  await verifyGenerationSnapshot(page)
  await verifyDeleteKeepsSnapshot(page)
  await verifyReloadPersists(page, evidenceDir)
}

export async function verifyPromptViewerReadOnly(page: Page): Promise<void> {
  await expect(page.getByTestId('prompt-readonly-note')).toBeVisible()
  await expect(page.getByTestId('prompt-item')).toHaveCount(2)
  await expect(page.getByTestId('prompt-edit')).toHaveCount(0)
  await expect(page.getByTestId('prompt-delete')).toHaveCount(0)
  await expect(page.getByTestId('prompt-category-form')).toHaveCount(0)
  await expect(page.getByTestId('prompt-form-submit')).toBeDisabled()
  await expect(page.getByTestId('prompt-gen-create')).toBeDisabled()
  await readSavedReference(page, oldText)
  await verifyOldReadback(page)
}
