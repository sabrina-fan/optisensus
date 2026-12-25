import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { referenceScreenshot, type ReferenceWebServices } from './cy-005-reference-web-services.mts'

async function assertLayoutCatalog(page: Page): Promise<void> {
  const source = page.getByTestId('reference-current-source')
  await expect(source).toHaveAttribute('data-kind', 'no-reference')
  await expect(source).toHaveAttribute('data-active-proposal-id', '')
  const panel = page.getByTestId('reference-layout-panel')
  await expect(panel).toBeVisible()
  const cards = page.getByTestId('reference-layout-card')
  await expect(cards).toHaveCount(3)
  const keys = await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-layout-key')))
  assert.deepEqual(keys, ['atlas-route', 'index-board', 'stage-dark'])
  const families = await cards.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('data-layout-family')),
  )
  assert.equal(new Set(families).size, 3)
  await expect(page.getByTestId('reference-proposal-item')).toHaveCount(0)
  await expect(page.getByTestId('reference-proposal-empty')).toBeVisible()
}

async function createLayoutProposal(page: Page): Promise<string> {
  await page.locator('[data-testid="reference-layout-use"][data-layout-key="index-board"]').click()
  await expect(page.getByTestId('reference-notice')).toContainText('已基于「索引看板」生成排版提案')
  await expect(page.getByTestId('reference-proposal-count')).toHaveText('1 份提案')
  const item = page.getByTestId('reference-proposal-item')
  await expect(item).toHaveCount(1)
  await expect(item).toHaveAttribute('data-kind', 'layouts')
  await expect(item).toHaveAttribute('data-revision', '1')
  await expect(item).toHaveAttribute('data-active', 'false')
  await expect(item).toHaveAttribute('data-current', 'true')
  await expect(item).toHaveAttribute('data-stale', 'false')
  const proposalId = (await item.getAttribute('data-proposal-id')) ?? ''
  assert.match(proposalId, /\S/u)
  const detail = page.getByTestId('reference-proposal-detail')
  await expect(detail).toHaveAttribute('data-proposal-id', proposalId)
  await expect(detail).toHaveAttribute('data-kind', 'layouts')
  await expect(detail).toHaveAttribute('data-revision', '1')
  await expect(detail).toHaveAttribute('data-active', 'false')
  await expect(detail).toHaveAttribute('data-current', 'true')
  await expect(page.getByTestId('reference-revision')).toHaveText('修订 v1')
  await expect(page.getByTestId('reference-trace')).toHaveAttribute('data-invoked', 'false')
  await expect(page.getByTestId('reference-trace-no-model')).toBeVisible()
  await expect(page.getByTestId('reference-proposal-source')).toHaveAttribute(
    'data-source-kind',
    'no-reference',
  )
  await expect(page.getByTestId('reference-original')).toHaveAttribute('data-title', '索引看板风格提案')
  await expect(page.getByTestId('reference-history-item')).toHaveCount(1)
  return proposalId
}

async function editLayoutProposal(page: Page, proposalId: string): Promise<void> {
  await page.getByTestId('reference-edit-title').fill('人工改标题排版提案')
  await page.getByTestId('reference-edit-summary').fill('人工润色后的排版摘要')
  await page.getByTestId('reference-edit-layout').selectOption('stage-dark')
  await page.getByTestId('reference-edit-palette').fill('#112233, #ffffff')
  await page.getByTestId('reference-edit-typography').fill('无衬线标题与等宽编号')
  await page.getByTestId('reference-edit-motion-notes').fill('卡片依次入场\n重点颜色高亮')
  await page.getByTestId('reference-edit-save').click()
  await expect(page.getByTestId('reference-notice')).toContainText('已保存风格提案修订 v2')
  const detail = page.getByTestId('reference-proposal-detail')
  await expect(detail).toHaveAttribute('data-proposal-id', proposalId)
  await expect(detail).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('reference-revision')).toHaveText('修订 v2')
  await expect(page.getByTestId('reference-edit-title')).toHaveValue('人工改标题排版提案')
  await expect(page.getByTestId('reference-edit-layout')).toHaveValue('stage-dark')
  await expect(page.getByTestId('reference-edit-palette')).toHaveValue('#112233, #ffffff')
  const original = page.getByTestId('reference-original')
  await expect(original).toHaveAttribute('data-title', '索引看板风格提案')
  await expect(original).toHaveAttribute('data-summary', /卡片网格分区呈现信息索引/u)
  const history = page.getByTestId('reference-history-item')
  await expect(history).toHaveCount(2)
  await expect(history.nth(1)).toHaveAttribute('data-revision', '2')
  await expect(history.nth(1)).toHaveAttribute('data-title', '人工改标题排版提案')
  await expect(page.getByTestId('reference-trace')).toHaveAttribute('data-invoked', 'false')
}

async function activateLayoutProposal(page: Page, proposalId: string): Promise<void> {
  await page.getByTestId('reference-activate').click()
  await expect(page.getByTestId('reference-notice')).toContainText('已启用「人工改标题排版提案」。')
  await expect(page.getByTestId('reference-proposal-detail')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('reference-active-note')).toBeVisible()
  await expect(page.getByTestId('reference-activate')).toBeDisabled()
  await expect(page.getByTestId('reference-current-source')).toHaveAttribute(
    'data-active-proposal-id',
    proposalId,
  )
  const item = page.locator(`[data-testid="reference-proposal-item"][data-proposal-id="${proposalId}"]`)
  await expect(item).toHaveAttribute('data-active', 'true')
  await expect(item).toHaveAttribute('data-revision', '2')
  await referenceScreenshot(page, '02-layout-proposal-active.png')
}

export async function runLayoutFlow(page: Page, _services: ReferenceWebServices): Promise<void> {
  await assertLayoutCatalog(page)
  await referenceScreenshot(page, '01-no-reference-layouts.png')
  const proposalId = await createLayoutProposal(page)
  await editLayoutProposal(page, proposalId)
  await activateLayoutProposal(page, proposalId)
}
