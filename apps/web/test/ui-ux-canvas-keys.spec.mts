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
    const original = await geometry(nodes)
    await thumbnails(nodes)
    await nodes.nth(8).locator('img').click({ timeout: 3000 })
    await expect(nodes.nth(8)).toHaveAttribute('data-selected', 'true')
    await page.keyboard.press('Escape')
    await capture(page, 'thumbnails')
    await checkAudio(page, nodes.nth(7))
    // 适应画布会改变持久化视口，先保存，再检查点选没有产生新改动。
    const save = page.getByTestId('board-save')
    await save.click()
    await expect(save).toBeDisabled()
    for (const node of await nodes.all()) {
      if ((await node.getAttribute('data-kind')) === 'audio') continue
      await node.click({ timeout: 2500 })
      await expect(node).toHaveAttribute('data-selected', 'true', { timeout: 1000 })
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await page.keyboard.press('Escape')
    }
    await expect(page.getByTestId('board-edge')).toHaveCount(11)
    await expect(page.getByTestId('board-save')).toBeDisabled()
    expect(await geometry(nodes)).toEqual(original)
    await dropOnBlank(page, nodes)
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
  await expect(nodes.nth(1)).toHaveAttribute('data-selected', 'true')
  await page.mouse.move(x - 14, y - 12)
  await page.mouse.down()
  await page.mouse.move(x + 255, y + 110, { steps: 6 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.soft(nodes.nth(1)).toHaveAttribute('data-selected', 'true', { timeout: 500 })
  await expect(board).toBeFocused()
  await page.keyboard.press('Escape')
  await count(page, 0)
  await reverseTool(page, x, y)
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

function geometry(nodes: Locator) {
  return nodes.evaluateAll((items) =>
    items.map((item) => {
      const { left, top, width, height } = (item as HTMLElement).style
      return { left, top, width, height }
    }),
  )
}

async function thumbnails(nodes: Locator) {
  for (const node of (await nodes.all()).slice(8)) {
    const box = await node.boundingBox()
    const input = await node.getByLabel('输入端口').first().boundingBox()
    const output = await node.getByLabel('输出端口').first().boundingBox()
    const image = await node.locator('img').boundingBox({ timeout: 3000 })
    console.log({ box, input, output, image })
    if (!box || !input || !output || !image) throw new Error('应显示缩略图与两端口')
    expect.soft(input.x + input.width).toBeLessThanOrEqual(output.x)
    expect.soft(image.height).toBeGreaterThanOrEqual(box.height * 0.7)
    expect.soft(image.width).toBeGreaterThanOrEqual(box.width * 0.7)
  }
}

async function checkAudio(page: Page, node: Locator) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '适应画布' }).click()
  await expect(node).toBeInViewport()
  await capture(page, 'audio')
  const edit = node.locator('header button')
  await edit.click({ timeout: 3500 })
  await expect(page.getByRole('dialog', { name: '节点属性' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const output = node.getByLabel('输出端口')
  await output.click({ timeout: 3000 })
  await expect(page.getByTestId('link-preview')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('link-preview')).toHaveCount(0)
  await expect(page.getByTestId('board-edge')).toHaveCount(11)
  await expect(page.getByRole('button', { name: '撤销', exact: true })).toBeDisabled()
}

async function reverseTool(page: Page, x: number, y: number) {
  const board = page.getByTestId('board')
  const pan = page.getByRole('button', { name: '平移', exact: true })
  await pan.click()
  await page.keyboard.press('Escape')
  await expect(board).toBeFocused()
  const view = await board.getAttribute('data-view')
  await page.keyboard.down('Space')
  await page.mouse.move(x - 14, y - 12)
  await page.mouse.down()
  await page.mouse.move(x + 165, y + 106, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  await count(page, 1)
  expect.soft(await board.getAttribute('data-view')).toBe(view)
  await pan.click()
  await page.keyboard.press('Escape')
}

async function dropOnBlank(page: Page, nodes: Locator) {
  const surface = page.getByTestId('board')
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.getByRole('button', { name: '适应画布' }).click()
    const area = await surface.boundingBox()
    if (!area) throw new Error('画布未显示')
    const point = { x: area.x + area.width / 2, y: area.y + area.height / 4 }
    await nodes.nth(7).getByLabel('输出端口').hover()
    await page.mouse.down()
    await page.mouse.move(point.x, point.y, { steps: 10 })
    expect(await surface.evaluate((el, p) => document.elementFromPoint(p.x, p.y) === el, point)).toBe(true)
    await page.mouse.up()
    const menu = page.getByRole('dialog', { name: '引用该节点生成' })
    await expect(menu).toBeInViewport({ ratio: 1 })
    await capture(page, 'blank-' + width)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(nodes).toHaveCount(12)
    await expect(page.getByTestId('board-edge')).toHaveCount(11)
  }
}
