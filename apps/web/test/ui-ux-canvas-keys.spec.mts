import { expect, test, type Page, type Locator } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { buildZip } from '../../api/test/support/imports-zip-builder.mts'
import { login } from './support/qa-ica-browser.mts'
import { owner } from './support/ic-005-services.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'

const media = readFileSync('public/ic-003/fixtures/mask-sample.png')
const sound = readFileSync('public/ic-003/fixtures/pace-sample.wav')
function fixture() {
  const date = '2026-12-22T10:00:00.000Z'
  const nodes = Array.from({ length: 12 }, (_, i) => {
    if (i === 7)
      return {
        id: 'sample-7',
        type: 'audio',
        title: '音轨',
        position: { x: 1430, y: 185 },
        width: 416,
        height: 144,
        metadata: { storageKey: 'sound', mimeType: 'audio/wav', bytes: sound.length },
      }
    const tiny = i >= 8
    const id = 'sample-' + i
    return {
      id,
      type: tiny ? 'image' : 'text',
      title: '镜头 ' + (i + 1),
      position: { x: 130 + (i % 4) * 210, y: 78 + Math.floor(i / 4) * 146 },
      width: tiny ? [22, 64, 124, 180][i - 8] : 180,
      height: tiny ? [118, 118, 70, 112][i - 8] : 110,
      metadata: tiny
        ? { storageKey: id, mimeType: 'image/png', bytes: media.length }
        : { content: '第 ' + (i + 1) + ' 镜的分镜文本' },
    }
  })
  const connections = nodes
    .slice(1)
    .map((n, i) => ({ id: 'edge-' + i, fromNodeId: 'sample-' + i, toNodeId: n.id }))
  const project = {
    id: 'keys',
    title: '十二镜头',
    createdAt: date,
    updatedAt: date,
    nodes,
    connections,
    viewport: { x: 0, y: 0, k: 0.87 },
  }
  const files = nodes.slice(7).map((n) => ({
    ...n.metadata,
    path: 'projects/keys/files/' + n.id + (n.type === 'audio' ? '.wav' : '.png'),
  }))
  const manifest = { exportedAt: date, app: 'infinite-canvas', version: 3, projects: [{ project, files }] }
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(manifest) },
    ...files.map((f) => ({ name: f.path, data: f.path.endsWith('.wav') ? sound : media })),
  ])
}

async function load(page: Page) {
  await page
    .getByTestId('archive-file-input')
    .setInputFiles({ name: 'keys.zip', mimeType: 'application/zip', buffer: fixture() })
  await page.getByTestId('archive-import-button').click()
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  await expect(page.getByTestId('board-node')).toHaveCount(12)
  await expect(page.getByTestId('board-edge')).toHaveCount(11)
  const back = page.getByRole('button', { name: '返回画布编辑区' })
  if (await back.isVisible()) await back.click()
  await page.getByTestId('board').scrollIntoViewIfNeeded()
}
const capture = (page: Page, name: string) =>
  page.getByTestId('board').screenshot({
    path: '../../.cache/ux-canvas-keys/' + (process.env.IC_KEYS ?? 'run') + '/' + name + '.png',
    animations: 'disabled',
  })
const count = async (page: Page, n: number) =>
  expect.soft(await page.locator('[data-node][data-selected=true]').count()).toBe(n)

async function keys(page: Page, nodes: Locator) {
  await nodes.first().click()
  await page.keyboard.press('Control+a')
  await count(page, 12)
  await page.keyboard.press('Escape')
  await count(page, 0)
  await capture(page, 'escape')
  for (const modifier of ['Control', 'Meta', 'Shift'] as const) {
    await page.keyboard.press('Escape')
    await nodes.first().click()
    await nodes.nth(1).click({ modifiers: [modifier] })
    await count(page, 2)
    await expect(page.getByRole('button', { name: '取消', exact: true })).toHaveCount(0)
    await nodes.first().click({ modifiers: [modifier] })
    await count(page, 1)
    await expect.soft(nodes.nth(1)).toHaveAttribute('data-selected', 'true', { timeout: 300 })
  }
}

test.use({ viewport: { width: 1600, height: 1100 } })
test('IC-001 合成十二镜头的键鼠选择、取消与缩略图', async ({ page }) => {
  const s = await startWebServices({ readThroughPlatform: true })
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    const user = await owner(s.apiBase, 'canvas-keys')
    await login(page, s.webBase, user.headers.Cookie)
    await page.goto(s.webBase + '/ic-001/canvas?workspaceId=' + user.workspace)
    await load(page)
    const nodes = page.getByTestId('board-node')
    await keys(page, nodes)
    await capture(page, 'open')
    await cancellation(page, nodes)
    await priority(page, nodes)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function cancellation(page: Page, nodes: Locator) {
  const board = page.getByTestId('board')
  const first = await nodes.first().boundingBox()
  if (!first) throw new Error('缺少首镜头')
  const { x, y } = first
  await page.mouse.move(x - 14, y - 12)
  await page.mouse.down()
  await page.mouse.move(x + 255, y + 110, { steps: 6 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await count(page, 0)
  await expect(board).toBeFocused()
  const port = nodes.first().getByLabel('输出端口')
  await port.hover()
  await page.mouse.down()
  await page.mouse.move(x + 300, y + 300, { steps: 5 })
  await expect(page.getByTestId('link-preview')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.getByTestId('link-preview')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('board-edge')).toHaveCount(11)
  await expect(page.getByTestId('board-save')).toBeDisabled()
  await expect(page.getByRole('button', { name: '撤销', exact: true })).toBeDisabled()
}

async function priority(page: Page, nodes: Locator) {
  await nodes.first().click()
  await page.keyboard.press('Meta+a')
  await count(page, 12)
  await page.getByTestId('board').dispatchEvent('keydown', { key: 'Escape', isComposing: true })
  await count(page, 12)
  await page.keyboard.press('Escape')
  await count(page, 0)
  await nodes.first().dblclick()
  const modal = page.getByRole('dialog', { name: '节点属性' })
  const name = modal.getByLabel('节点名称')
  await name.press('ControlOrMeta+a')
  await name.press('Backspace')
  await expect(name).toHaveValue('')
  await count(page, 1)
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await count(page, 1)
  await expect(nodes).toHaveCount(12)
  await expect(page.getByTestId('board-save')).toBeDisabled()
  await page.keyboard.press('Escape')
  await count(page, 0)
}
