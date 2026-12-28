import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'
import { root } from './support/identity-fixtures.mts'
import { directorServices, owner, create, type Owner } from './support/ic-005-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'
async function openScene(page: Page, user: Owner, webBase: string) {
  await page.goto(webBase + '/login')
  await page.getByTestId('login-email').fill(user.email)
  await page.getByTestId('login-password').fill(permissionPasswords.changed)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(webBase + '/ic-001/canvas')
  await page.getByTestId('canvas-item').filter({ hasText: '全景画布' }).click()
  await page.getByTestId('canvas-director-new').click()
  await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
  await page
    .getByLabel('导入本机全景图')
    .setInputFiles(resolve(root, 'apps/web/public/ic-004/fixtures/grid.png'))
  await expect(page.getByTestId('panorama-meta')).toContainText('grid.png')
  await page.waitForFunction(() => {
    const key =
      document.querySelector('[data-testid="director-stage-canvas"]')?.getAttribute('data-render-key') ?? ''
    return key.includes(':pano-') && key.endsWith(':0:60:ready')
  })
}
function checkSavedScene(saved: NonNullable<ReturnType<typeof parseCanvas>>) {
  const source = saved.document.nodes.find((node) => node.type === 'panorama')
  assert.ok(source)
  assert.equal(source.metadata.mimeType, 'image/png')
  const director = saved.document.nodes.find((node) => node.type === 'director')
  assert.ok(director)
  assert.equal(
    (director.metadata.directorProject as { scene: { panorama: { yaw: number; radius: number } } }).scene
      .panorama.yaw,
    25,
  )
  assert.ok(
    saved.document.edges.some((edge) => edge.fromNodeId === source.id && edge.toNodeId === director.id),
  )

  return director
}
test('IC-DIR-SCENE 项目画布保存全景来源和截图，重开可继续取景', { timeout: 120000 }, async (t) => {
  const services = await directorServices()
  t.after(() => services.close())
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const user = await owner(services.apiBase, 'panorama')
  const canvas = await create(user, '全景画布', false)
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(10000)
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  try {
    await openScene(page, user, services.webBase)
    await page.getByLabel('全景图水平旋转').fill('25')
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="director-stage-canvas"]')
        ?.getAttribute('data-render-key')
        ?.endsWith(':25:60:ready'),
    )
    await page.getByTestId('director-capture').click()
    await expect(page.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'ok')
    await page.getByTestId('director-close').click()
    await expect(page.getByTestId('canvas-node-count')).toHaveText('3')
    const response = await fetch(user.base + '/' + canvas.id, { headers: user.headers })
    assert.equal(response.status, 200)
    const saved = parseCanvas(asRecord(await response.json())?.canvas)
    assert.ok(saved)
    assert.equal(saved.version, canvas.version + 1)
    const director = checkSavedScene(saved)

    await page.reload()
    await page.getByTestId('canvas-item').filter({ hasText: '全景画布' }).click()
    await page.getByTestId('canvas-director-' + director.id).click()
    await expect(page.getByTestId('panorama-meta')).toContainText('grid.png')
    await page.waitForFunction(() => {
      const key =
        document.querySelector('[data-testid="director-stage-canvas"]')?.getAttribute('data-render-key') ?? ''
      return key.includes(':pano-') && key.endsWith(':25:60:ready')
    })
    await expect(page.getByTestId('director-capture')).toBeEnabled()
    await page.getByTestId('panorama-strip').scrollIntoViewIfNeeded()
    await page.screenshot({ path: resolve(root, '.cache/ic-005/canvas-panorama.png') })
    await verifyOrbitGrid(page)
    await checkFormats(page)
    const fresh = await browser.newPage({ serviceWorkers: 'block' })
    await blockExternal(fresh, services.webBase, blocked)
    await fresh.context().addCookies(await page.context().cookies())
    await checkDeniedExport(fresh, saved, services.webBase)
    assert.deepEqual(blocked, [])
  } finally {
    await page.close()
  }
})

async function checkFormats(page: Page) {
  const control = page.getByLabel('导入本机全景图')
  await control.setInputFiles({ name: 'bad.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('broken') })
  await expect(page.getByRole('alert').filter({ hasText: '无法解码' })).toBeVisible()
  await expect(page.getByTestId('panorama-meta')).toContainText('grid.png')
  for (const mimeType of ['image/jpeg', 'image/webp']) {
    const data = await page.evaluate((mime) => {
      const canvas = document.createElement('canvas')
      canvas.width = 513
      canvas.height = 256
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#123abc'
      ctx.fillRect(0, 0, 513, 256)
      return canvas.toDataURL(mime)
    }, mimeType)
    const name = 'scene.' + mimeType.slice(6)
    await control.setInputFiles({ name, mimeType, buffer: Buffer.from(data.split(',')[1]!, 'base64') })
    await expect(page.getByTestId('panorama-meta')).toContainText(name)
    await expect(page.getByTestId('panorama-strip')).toBeVisible()
    await expect(page.getByTestId('director-capture')).toBeEnabled()
  }
  await page.getByLabel('全景图水平旋转').fill('70')
  await page.getByRole('button', { name: '重置全景' }).click()
  await expect(page.getByLabel('全景图水平旋转')).toHaveValue('0')
}

async function checkDirections(page: Page, press: (name: string) => Promise<void>) {
  const by = (id: string) => page.getByTestId(id)
  for (const [name, pitch, yaw] of [
    ['后', 0, 180],
    ['左', 0, 90],
    ['右', 0, -90],
    ['顶', -90, 0],
    ['底', 90, 0],
    ['前', 0, 0],
  ] as const) {
    await press(name + '视图')
    await expect(by('camera-rotation-x')).toHaveValue(String(pitch))
    await expect(by('camera-rotation-y')).toHaveValue(String(yaw))
  }
}

async function checkFrameMask(page: Page) {
  const mask = page.getByTestId('director-frame-mask')
  await expect(mask).toBeVisible()
  const bounds = await mask.boundingBox()
  const frame = await page.getByTestId('director-stage-canvas').boundingBox()
  assert.ok(bounds && frame)
  for (const key of ['x', 'y', 'width', 'height'] as const) assert.ok(Math.abs(bounds[key] - frame[key]) < 1)
  assert.notEqual(await mask.evaluate((el) => getComputedStyle(el).boxShadow), 'none')
}

async function captureShot(page: Page, count: number) {
  await page.getByTestId('director-capture').click()
  await expect(page.getByTestId('graph-summary')).toHaveAttribute('data-shots', String(count))
}

test('IC-DIR-VIEW 六面方向、全屏与九宫格只改变预览，横竖构图和写回一致', { timeout: 90000 }, async (t) => {
  const { DirectorLabHarness } = await import('./support/ic-005-director-lab-harness.mts')
  const harness = await DirectorLabHarness.start()
  t.after(() => harness.close())
  const { context, page, blocked } = await harness.openPage()
  t.after(() => context.close())
  const by = (id: string) => page.getByTestId(id)
  await expect(by('director-lab')).toHaveAttribute('data-hydrated', 'true')
  await by('director-open').click()
  await expect(by('director-stage')).toHaveAttribute('data-ready', 'true')
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click({ timeout: 4000 })
  await checkDirections(page, press)
  const canvas = by('director-stage-canvas')
  const snapshot = () => canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL())
  const rotation = await by('camera-spec').textContent()
  const withGuides = await snapshot()
  await expect(by('director-stage-canvas')).toHaveAttribute('width', '960')
  await captureShot(page, 1)
  await press('进入全屏')
  await expect(by('director-viewport')).toHaveAttribute('data-expanded', 'true')
  await checkFrameMask(page)
  const wide = await canvas.boundingBox()
  assert.ok(wide && Math.abs(wide.width / wide.height - 16 / 9) < 0.005)
  assert.equal(
    await page.evaluate(() => document.fullscreenElement?.getAttribute('data-testid')),
    'director-viewport',
  )
  await press('九宫格')
  assert.notEqual(await snapshot(), withGuides)
  await page.screenshot({ path: harness.screenshotPath('view-wide.png') })
  await press('退出全屏')
  await expect(by('director-viewport')).toHaveAttribute('data-expanded', 'false')
  assert.equal(await by('camera-spec').textContent(), rotation)
  await captureShot(page, 2)
  const sha = await by('graph-node-director-shot-1').getAttribute('data-sha256')
  assert.match(sha ?? '', /^[0-9a-f]{64}$/u)
  assert.equal(await by('graph-node-director-shot-2').getAttribute('data-sha256'), sha)
  await by('camera-aspect').selectOption('9:16')
  await press('九宫格')
  const portrait = await by('camera-spec').textContent()
  await press('进入全屏')
  await expect(by('director-viewport')).toHaveAttribute('data-expanded', 'true')
  await checkFrameMask(page)
  const rect = await canvas.boundingBox()
  assert.ok(rect && Math.abs(rect.width / rect.height - 9 / 16) < 0.005)
  await page.screenshot({ path: harness.screenshotPath('view-portrait.png') })
  await press('退出全屏')
  assert.equal(await by('camera-spec').textContent(), portrait)
  await captureShot(page, 3)
  const portraitSha = await by('graph-node-director-shot-3').getAttribute('data-sha256')
  assert.match(portraitSha ?? '', /^[0-9a-f]{64}$/u)
  assert.notEqual(portraitSha, sha)
  await press('九宫格')
  await captureShot(page, 4)
  assert.equal(await by('graph-node-director-shot-4').getAttribute('data-sha256'), portraitSha)
  assert.deepEqual(blocked, [])
})

async function verifyOrbitGrid(page: Page) {
  const grid = page.getByRole('checkbox', { name: '显示网格' })
  const shots = page.getByTestId('pending-shot')
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const hashes = () => shots.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-sha256')))
  await expect(grid).toBeChecked()
  await press('环绕十二方位')
  await expect(shots).toHaveCount(12, { timeout: 30000 })
  const first = await hashes()
  assert.equal(new Set(first).size, 12)
  assert.deepEqual(
    await shots.locator('img').evaluateAll((ns) => ns.map((n) => n.getAttribute('alt'))),
    Array.from({ length: 12 }, (_, i) => i * 30 + '°'),
  )
  await expect(grid).toBeChecked()
  await press('清空暂存')
  await expect(shots).toHaveCount(0)
  await grid.uncheck()
  await press('环绕四方位')
  await expect(shots).toHaveCount(4, { timeout: 15000 })
  assert.deepEqual(
    await hashes(),
    first.filter((_, i) => i % 3 === 0),
  )
  await expect(grid).not.toBeChecked()
  await press('清空暂存')
  await grid.check()
}

async function checkDeniedExport(
  page: Page,
  saved: NonNullable<ReturnType<typeof parseCanvas>>,
  base: string,
) {
  const source = saved.document.nodes.find((node) => node.type === 'panorama')!
  const director = checkSavedScene(saved)
  const data = await readFile(resolve(root, 'apps/web/public/ic-004/fixtures/grid.png'))
  const storageKey = 'test:archived'
  delete source.metadata.dataUrl
  source.metadata.storageKey = storageKey
  const project = director.metadata.directorProject as { scene: { panorama: { archived?: boolean } } }
  project.scene.panorama.archived = true
  saved.document.media.push({ storageKey, path: 'test/grid.png', mimeType: 'image/png', bytes: data.length })
  await page.route('**/canvases/' + saved.id, (route) =>
    route.fulfill({ json: { status: 'ok', canvas: saved } }),
  )
  let denied = false
  await page.route('**/media/preview?**nodeId=' + source.id, (route) =>
    route.fulfill(denied ? { status: 403 } : { contentType: 'image/png', body: data }),
  )
  await page.goto(base + '/ic-001/canvas')
  await page.getByTestId('canvas-item').filter({ hasText: '全景画布' }).click()
  await page.getByTestId('canvas-director-' + director.id).click()
  const canvas = page.getByTestId('director-stage-canvas')
  const pixels = () => canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL())
  await expect(canvas).toHaveAttribute('data-render-key', /ready$/u)
  const before = await pixels()
  denied = true
  const video = page.getByRole('button', { name: '导出 MP4' })
  await video.click()
  const panel = page.getByTestId('director-movie')
  await expect(panel).toContainText('无权读取')
  assert.ok((await pixels()) !== before)
  await expect(page.getByTestId('panorama-strip')).toHaveCount(0)
  await expect(page.getByTestId('director-capture')).toBeDisabled()
  await expect(video).toBeDisabled()
  await expect(panel.getByRole('link')).toHaveCount(0)
}
