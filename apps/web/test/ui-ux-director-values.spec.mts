import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { create, directorServices, owner, type Owner } from './support/ic-005-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'
import type { DirectorProject } from '../app/ic-005/director-lab/model.ts'

test.use({
  viewport: { width: 1440, height: 900 },
  reducedMotion: 'reduce',
  launchOptions: {
    args: [
      '--enable-unsafe-swiftshader',
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    ],
  },
})

async function read(user: Owner, id: string) {
  const res = await fetch(user.base + '/' + id, { headers: user.headers })
  expect(res.status).toBe(200)
  const canvas = parseCanvas(asRecord(await res.json())?.canvas)
  const node = canvas?.document.nodes.find((n) => n.type === 'director')
  if (!node?.metadata.directorProject) throw new Error('缺少已保存的导演工程')
  const project = node.metadata.directorProject as DirectorProject
  const position = project.objects[0]!.transform.position
  const keys = project.timeline?.keys
  console.log({ version: canvas?.version, position, keys: JSON.stringify(keys) })
  return { position, keys, id: node.id }
}
async function ready(page: Page) {
  await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true', { timeout: 18000 })
}
async function edit(page: Page, value: string) {
  const x = page.getByRole('spinbutton', { name: /^(基础值|第 \d+ 帧)位置X$/ })
  await x.fill(value)
  await x.press('Tab')
  await expect(page.getByTestId('director-save-status')).toContainText('已保存', { timeout: 12000 })
}

test('IC-005 手动改基础位置不串入帧值，自动帧只改当前采样，重开一致', async ({ page }, info) => {
  const s = await directorServices(true)
  try {
    const user = await owner(s.apiBase, 'director-values')
    const canvas = await create(user, '角色走位', false)
    await blockExternal(page, s.webBase, s.blocked, [new URL(s.assets.url).origin])
    await loginBrowserAccount(page, s.webBase, user.email)
    await page.goto(s.webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + canvas.id)
    await page.getByTestId('canvas-director-new').click({ timeout: 10000 })
    await ready(page)
    await page.getByLabel('关键帧位置X').fill('1')
    await page.getByLabel('关键帧位置Y').fill('0.5')
    await page.getByRole('button', { name: '添加关键帧' }).click()
    await expect(page.getByRole('button', { name: '更新关键帧' })).toBeEnabled()
    await edit(page, '3')
    await page.screenshot({ path: info.outputPath('manual.png') })
    const state = await read(user, canvas.id)
    expect.soft(state.position).toEqual([3, 0, 0])
    expect(state.keys).toMatchObject([{ frame: 0, field: 'position', value: [1, 0.5, 0] }])
    await expect(page.getByRole('spinbutton', { name: /^(基础值|第 \d+ 帧)位置X$/ })).toHaveValue('3')
    await expect(page.getByLabel('基础值位置Y')).toHaveValue('0')
    await expect(page.getByLabel('关键帧位置X')).toHaveValue('1')
    await expect(page.getByTestId('director-position-x')).toHaveValue('1')
    await autoAndReopen(page, user, canvas.id, info)
    expect(s.blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function autoAndReopen(page: Page, user: Owner, id: string, info: TestInfo) {
  const x = page.getByRole('spinbutton', { name: /^(基础值|第 \d+ 帧)位置X$/ })
  const auto = page.getByLabel('自动关键帧', { exact: true })
  await auto.check()
  await expect(x).toHaveValue('1')
  await edit(page, '4')
  const changed = await read(user, id)
  expect(changed.position).toEqual([3, 0, 0])
  expect(changed.keys).toMatchObject([{ frame: 0, field: 'position', value: [4, 0.5, 0] }])
  await expect(x).toHaveValue('4')
  await page.reload()
  await page.getByTestId('canvas-director-' + changed.id).click({ timeout: 10000 })
  await ready(page)
  await expect(auto).not.toBeChecked()
  await expect(x).toHaveValue('3')
  await expect(page.getByLabel('关键帧位置X')).toHaveValue('4')
  await page.getByRole('button', { name: '锁定所选', exact: true }).click()
  await expect(x).toBeDisabled()
  await expect(page.getByRole('button', { name: '更新关键帧' })).toBeDisabled()
  await page.getByRole('button', { name: '解锁所选', exact: true }).click()
  await expect(x).toBeEnabled()
  await page.getByLabel('关键帧位置X').fill('5')
  await page.getByRole('button', { name: '更新关键帧' }).click()
  await expect(page.getByTestId('director-save-status')).toContainText('已保存')
  const manual = await read(user, id)
  expect(manual.position).toEqual([3, 0, 0])
  expect(manual.keys).toMatchObject([{ frame: 0, field: 'position', value: [5, 0.5, 0] }])
  await inspectLayouts(page, info)
  await longName(page, info)
}

function contrast(el: Element) {
  const luminance = (color: string) => {
    const [r = 0, g = 0, b = 0] = color
      .slice(4, -1)
      .split(',')
      .map(Number)
      .map((n) => n / 255)
      .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const { color, backgroundColor } = getComputedStyle(el)
  const values = [luminance(color), luminance(backgroundColor)]
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)
}

async function inspectLayouts(page: Page, info: TestInfo) {
  const x = page.getByRole('spinbutton', { name: '基础值位置X' })
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      const ratio = await x.evaluate(contrast)
      console.log('位置对比度', width, colorScheme, ratio)
      expect.soft(ratio).toBeGreaterThanOrEqual(4.5)
      for (const [name, el] of [
        ['values', x.locator('xpath=ancestor::fieldset[1]')],
        ['motion', page.getByTestId('motion-panel')],
      ] as const) {
        await el.scrollIntoViewIfNeeded()
        console.log(name, width, colorScheme, await el.evaluate((e) => [e.clientWidth, e.scrollWidth]))
        expect.soft(await el.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
        await el.screenshot({ path: info.outputPath(name + '-' + width + '-' + colorScheme + '.png') })
      }
    }
  }
  await expect(page.getByTestId('motion-panel')).toContainText('基础值 3')
  await expect(page.getByTestId('motion-panel')).toContainText('当前采样 5')
}

async function longName(page: Page, info: TestInfo) {
  const name = '角色 A · 镜头 12 近景 ' + 'Panorama_横移_1080p'.repeat(5)
  await page.getByLabel('对象名称', { exact: true }).fill(name)
  await page.getByTestId('director-asset-panel').getByRole('button', { name: '重命名', exact: true }).click()
  const panel = page.getByTestId('motion-panel')
  await expect(panel).toContainText(name)
  const marker = panel.getByRole('button', { name: name + ' 0 帧 位置', exact: true })
  await page.getByLabel('分镜播放头').fill('30')
  await marker.press('Enter')
  await expect(page.getByLabel('分镜播放头')).toHaveValue('0')
  await expect(marker).toBeFocused()
  await expect(panel.getByRole('button', { name: '更新关键帧' })).toBeEnabled()
  expect(await panel.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await panel.screenshot({ path: info.outputPath('long-name.png') })
}
