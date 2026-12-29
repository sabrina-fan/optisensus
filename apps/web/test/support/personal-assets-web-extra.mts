import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import type { WebServices } from './identity-web-services.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'
import { permissionApiRequest } from './permissions-web-api.mts'
import {
  collectEntries,
  openIcWorkbench,
  receiptOf,
  waitForLibraryReady,
  type ReceiptAttrs,
} from './personal-assets-web-flow.mts'
import { cardById, personalScreenshot } from './personal-assets-web-fixtures.mts'

type ExtraEnv = { services: WebServices; data: WebPermissionData; blocked: string[] }

async function createCanvasReferenceTarget(env: ExtraEnv): Promise<string> {
  const base = `/v1/workbench/workspaces/${env.data.workspaces.ic}/workbenches/ic/canvases`
  const created = await permissionApiRequest(env.services.apiBase, base, {
    method: 'POST',
    cookie: env.data.accounts.ic.cookie,
    body: { name: '个人素材真实引用' },
  })
  assert.equal(created.status, 201, created.text)
  const canvas = created.body.canvas as {
    id: string
    version: number
    document: Record<string, unknown>
  }
  const nodeId = randomUUID()
  const node = {
    id: nodeId,
    type: 'text',
    title: '真实引用节点',
    position: { x: 80, y: 80 },
    width: 288,
    height: 168,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata: { content: '引用目标' },
  }
  const saved = await permissionApiRequest(env.services.apiBase, `${base}/${canvas.id}/document`, {
    method: 'PUT',
    cookie: env.data.accounts.ic.cookie,
    body: {
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes: [node] },
    },
  })
  assert.equal(saved.status, 200, saved.text)
  return `canvas:${canvas.id}:node:${nodeId}`
}

async function createTextThroughUi(page: Page): Promise<string> {
  await page.getByTestId('personal-create-toggle').click()
  await page.getByTestId('personal-create-title').fill('页面新建提示词')
  await page.getByTestId('personal-create-content').fill('窗边书桌与台灯')
  await page.getByTestId('personal-create-tags').fill('室内, 夜景')
  await page.getByTestId('personal-create-category').fill('提示词')
  await page.getByTestId('personal-create-submit').click()
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(8, { timeout: 15000 })
  await expect(page.getByTestId('personal-assets-notice')).toContainText('已保存文字素材')
  const entries = await collectEntries(page)
  const created = entries.find((entry) => entry.title === '页面新建提示词')
  assert.ok(created)
  return created.id
}

async function verifyFilters(page: Page, entryId: string): Promise<void> {
  const labels = await page
    .getByTestId('personal-asset-kind')
    .evaluateAll((nodes) =>
      nodes.map((node) => [node.textContent, getComputedStyle(node).backgroundColor] as const),
    )
  const colors = new Map(labels)
  expect(new Set(colors.keys())).toEqual(new Set(['文字', '图片', '视频']))
  expect(new Set(colors.values()).size).toBe(colors.size)
  await page.getByTestId('personal-filter-toggle').click()
  await page.getByTestId('personal-kind-filter').selectOption('text')
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(3)
  await page.getByTestId('personal-kind-filter').selectOption('')
  await page.getByTestId('personal-category-filter').selectOption('提示词')
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(3)
  await page.getByTestId('personal-category-filter').selectOption('')
  await page.getByTestId('personal-tag-filter').selectOption('湖边')
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(2)
  await page.getByTestId('personal-tag-filter').selectOption('')
  await page.getByTestId('personal-search-input').fill('页面新建')
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(1)
  await expect(cardById(page, entryId)).toBeVisible()
  await page.getByTestId('personal-search-input').fill('')
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(8)
}

async function verifyEditAndReference(page: Page, entryId: string, referenceTarget: string): Promise<void> {
  const card = cardById(page, entryId)
  await card.getByTestId('personal-asset-edit').click()
  await card.getByTestId('personal-edit-title').fill('页面更新提示词')
  await card.getByTestId('personal-edit-content').fill('页面更新内容')
  await card.getByTestId('personal-edit-save').click()
  await expect(page.getByTestId('personal-assets-notice')).toContainText('已更新素材')
  await expect(card.getByTestId('personal-asset-title')).toHaveText('页面更新提示词')
  await card.getByTestId('personal-reference-target').fill(referenceTarget)
  await card.getByTestId('personal-reference-add').click()
  await expect(card.getByTestId('personal-asset-reference')).toHaveCount(1)
  await expect(card.getByTestId('personal-asset-reference')).toContainText(referenceTarget)
  await page.getByTestId('personal-kind-filter').selectOption('text')
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(3)
  await personalScreenshot(page, 'create-filter-reference.png')
  await page.getByTestId('personal-kind-filter').selectOption('')
  await card.getByTestId('personal-reference-remove').click()
  await expect(card.getByTestId('personal-asset-reference')).toHaveCount(0)
}

export async function runOwnerActionsScenario(page: Page, env: ExtraEnv): Promise<ReceiptAttrs> {
  const assetsOrigin = new URL(env.services.assets.url).origin
  const referenceTarget = await createCanvasReferenceTarget(env)
  await blockExternal(page, env.services.webBase, env.blocked, [assetsOrigin])
  await loginBrowserAccount(page, env.services.webBase, env.data.accounts.ic.email)
  await openIcWorkbench(page, env.services.webBase, env.data.workspaces.ic)
  await waitForLibraryReady(page, { total: 7, videos: 3, images: 2 })
  const entryId = await createTextThroughUi(page)
  await verifyFilters(page, entryId)
  await verifyEditAndReference(page, entryId, referenceTarget)
  await page.getByTestId('personal-sync-button').click()
  await expect(page.getByTestId('personal-assets-notice')).toContainText('同步核对完成')
  await expect(page.getByTestId('personal-assets-notice')).toContainText('缺失版本 0 项')
  await waitForLibraryReady(page, { total: 8, videos: 3, images: 2 })
  const remove = cardById(page, entryId).getByTestId('personal-asset-delete')
  await expect(remove).toBeEnabled()
  await remove.scrollIntoViewIfNeeded()
  await expect(remove).toBeInViewport()
  await remove.click()
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(7, { timeout: 15000 })
  await expect(page.getByTestId('personal-assets-notice')).toContainText('已删除条目')
  const receipt = await receiptOf(page)
  assert.equal(receipt.entryCount, '7')
  return receipt
}

export async function runViewerScenario(page: Page, env: ExtraEnv, viewerEmail: string): Promise<void> {
  const assetsOrigin = new URL(env.services.assets.url).origin
  await blockExternal(page, env.services.webBase, env.blocked, [assetsOrigin])
  await loginBrowserAccount(page, env.services.webBase, viewerEmail)
  await openIcWorkbench(page, env.services.webBase, env.data.workspaces.ic)
  await expect(page.getByTestId('personal-assets-loading')).toHaveCount(0, { timeout: 15000 })
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(0)
  await expect(page.getByTestId('personal-assets-empty')).toContainText('个人素材库为空')
  await expect(page.getByTestId('personal-assets-readonly')).toContainText('当前为只读角色')
  await expect(page.getByTestId('personal-import-input')).toHaveCount(0)
  await expect(page.getByTestId('personal-create-submit')).toHaveCount(0)
  await expect(page.getByTestId('personal-sync-button')).toHaveCount(0)
  await expect(page.getByTestId('personal-reconcile-button')).toHaveCount(0)
  const receipt = await receiptOf(page)
  assert.equal(receipt.entryCount, '0')
  assert.equal(receipt.receiptId, '')
  await page.getByTestId('personal-export-button').click()
  await expect(page.getByTestId('personal-assets-notice')).toHaveAttribute('data-tone', 'error')
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(0)
  await personalScreenshot(page, 'viewer-readonly.png')
}
