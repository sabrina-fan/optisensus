import { lens, restoredLens } from './support/ui-004-optics.mts'
import { readFile, writeFile } from 'node:fs/promises'
import { canvasArchive } from '../../api/test/support/canvas-archive-fixture.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { chromium, expect, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  createProject,
  inviteMember,
  acceptInvitation,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './support/permissions-web-api.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'

const evidence = resolve(root, '.cache/ui-004')
async function manage(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(page.getByTestId('canvas-item')).toHaveCount(0)
  await expect(button('新建空白画布')).toBeEnabled()
  await button('新建空白画布').click()
  await expect(page.getByTestId('canvas-detail-name')).toHaveText('未命名画布')
  await page.getByTestId('canvas-name-input').fill('海岸影像')
  await page.getByTestId('canvas-rename-button').click()
  await expect(page.getByTestId('canvas-detail-name')).toHaveText('海岸影像')
  await button('复制画布').click()
  await expect(page.getByTestId('canvas-item')).toHaveCount(2)
  await expect(page.getByTestId('canvas-detail-name')).toContainText('副本')
  await button('删除画布').click()
  await button('确认删除').click()
  await expect(page.getByTestId('canvas-item')).toHaveCount(1)
  await page.reload()
  await expect(page.getByTestId('canvas-detail-name')).toHaveText('海岸影像')
}

test('UI-004 无归档新建、改名、复制、删除与重开', { timeout: 180000 }, async (t) => {
  const services = await startWebServices()
  t.after(() => services.close())
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const email = 'board@example.test'
  const { cookie } = await createSessionAccount(services.apiBase, email, 'board')
  const workspace = await createWorkspace(services.apiBase, email, '海岸工作室')
  await grantEntitlement(services.apiBase, cookie, workspace, 'ic')
  await createProject(services.apiBase, cookie, workspace, 'ic', '海岸长片')
  const login = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
  const blocked: string[] = []
  await blockExternal(login, services.webBase, blocked)
  await login.goto(services.webBase + '/login')
  await login.getByTestId('login-email').fill(email)
  await login.getByTestId('login-password').fill(permissionPasswords.changed)
  await login.getByTestId('login-submit').click()
  await expect(login).toHaveURL(/\/workbench$/u)
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: evidence, size: { width: 1440, height: 900 } },
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(5000)
  await page.context().addCookies(await login.context().cookies())
  await login.close()
  await blockExternal(page, services.webBase, blocked)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await measure(page)
  await failedList(page, services.webBase, workspace)
  await expect(page.getByTestId('canvas-archive-workbench')).toHaveAttribute('data-workspace-id', workspace)
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await page.screenshot({ path: resolve(evidence, 'empty.png') })
  await manage(page)
  await board(page)
  await exercises(page)
  await gestures(page)
  await appearance(page)
  await assistant(page)
  await archive(page)
  await conflict(page)
  await page.close()
  await page.video()?.saveAs(resolve(evidence, 'canvas.webm'))
  await readonlyAccess({ browser, services, workspace, cookie, blocked })
  assert.deepEqual(errors, [])
  assert.deepEqual(blocked, [])
})

async function board(page: Page) {
  const surface = page.getByTestId('board')
  const nodes = page.getByTestId('board-node')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(surface).toBeVisible()
  await button('添加文本').click()
  await button('添加图片').click()
  await expect(nodes).toHaveCount(2)
  const source = nodes.first().getByLabel('输出端口')
  const target = nodes.last().getByLabel('输入端口')
  await source.click()
  await expect(page.getByTestId('link-preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('link-preview')).toHaveCount(0)
  await source.dragTo(target)
  const edges = page.getByTestId('board-edge')
  await expect(edges).toHaveCount(1)
  await nodes.last().focus()
  await page.keyboard.press('Delete')
  await expect(nodes).toHaveCount(1)
  await expect(edges).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(nodes.last()).toBeFocused()
  await expect(edges).toHaveCount(1)
  await button('放大画布').click()
  await page.getByTestId('board-background').selectOption('dots')
  await button('保存画布').click()
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'success')
  const transform = await surface.getAttribute('data-view')
  await page.reload()
  await expect(nodes).toHaveCount(2)
  await expect(edges).toHaveCount(1)
  await expect(surface).toHaveAttribute('data-view', String(transform))
  await expect(page.getByTestId('board-background')).toHaveValue('dots')
}

async function gestures(page: Page) {
  const surface = page.getByTestId('board')
  const nodes = page.getByTestId('board-node')
  const box = await surface.boundingBox()
  assert.ok(box)
  const drag = async (x: number, y: number, dx: number, dy: number) => {
    await page.mouse.move(box.x + x, box.y + y)
    await page.mouse.down()
    await page.mouse.move(box.x + x + dx, box.y + y + dy, { steps: 16 })
    await page.mouse.up()
  }
  const before = await nodes.last().boundingBox()
  assert.ok(before)
  await drag(before.x - box.x + 100, before.y - box.y + 80, 40, 5)
  const first = await nodes.first().boundingBox(),
    second = await nodes.last().boundingBox()
  assert.ok(first && second)
  assert.equal(first.y, second.y)
  assert.ok(Math.abs(second.x - before.x - 40) < 1)
  await drag(870, 388, -790, -310)
  await expect(surface.locator('[data-selected=true]')).toHaveCount(2)
  await page.keyboard.press('Control+g')
  await expect(nodes).toHaveCount(3)
  await page.keyboard.press('Control+z')
  await expect(nodes).toHaveCount(2)
  await page.keyboard.press('Control+Shift+z')
  await expect(nodes).toHaveCount(3)
  await page.keyboard.press('Control+z')
  await dropMedia(page, box)
}
async function dropMedia(page: Page, box: { x: number; y: number }) {
  const nodes = page.getByTestId('board-node')
  const surface = page.getByTestId('board')
  const file = await page.evaluateHandle(async () => {
    const tile = document.createElement('canvas')
    tile.width = 360
    tile.height = 180
    const ctx = tile.getContext('2d')!
    const sky = ctx.createLinearGradient(0, 0, 0, 180)
    sky.addColorStop(0, '#da8150')
    sky.addColorStop(0.6, '#ffda97')
    sky.addColorStop(0.61, '#136577')
    sky.addColorStop(1, '#003b48')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, 360, 180)
    ctx.fillStyle = '#fff4ce'
    ctx.beginPath()
    ctx.arc(230, 76, 18, 0, Math.PI * 2)
    ctx.fill()
    const data = new DataTransfer()
    data.items.add(
      new File([await (await fetch(tile.toDataURL())).blob()], '海岸.png', { type: 'image/png' }),
    )
    return data
  })
  await surface.dispatchEvent('drop', { clientX: box.x + 890, clientY: box.y + 170, dataTransfer: file })
  await expect(nodes.last().getByRole('img')).toBeVisible()
  await page.getByRole('button', { name: '地图', exact: true }).click()
  await viewport(page)
  await metrics(page)
  await lens(page, evidence)
  await page.getByRole('button', { name: '保存画布', exact: true }).click()
  await expect(page.getByTestId('board-node').last().getByRole('img')).toBeVisible()
  await expect(page.getByRole('button', { name: '保存画布', exact: true })).toBeDisabled()
  await expect(page.getByTestId('canvas-node-count')).toHaveText('3')
  await page.reload()
  await expect(nodes.last().getByRole('img')).toBeVisible()
}

async function viewport(page: Page) {
  const surface = page.getByTestId('board')
  const box = await surface.boundingBox()
  assert.ok(box)
  const view = async () =>
    JSON.parse(String(await surface.getAttribute('data-view'))) as { x: number; y: number; k: number }
  const initial = await view()
  await page.mouse.move(box.x + 710, box.y + 375)
  for (const delta of [-100, -100, 100, 100]) {
    const old = await view()
    await page.mouse.wheel(0, delta)
    await expect.poll(async () => (await view()).k).not.toEqual(old.k)
    const next = await view()
    assert.ok(Math.abs((710 - next.x) / next.k - (710 - initial.x) / initial.k) < 1)
  }
  const pan = page.getByRole('button', { name: '平移', exact: true })
  await pan.click()
  await page.mouse.move(box.x + 740, box.y + 455)
  await page.mouse.down()
  await page.mouse.move(box.x + 805, box.y + 535, { steps: 16 })
  await page.mouse.up()
  await expect.poll(async () => (await view()).x).toBeCloseTo(initial.x + 65)
  await pan.click()
}
async function appearance(page: Page) {
  await restoredLens(page)
  await page.getByRole('button', { name: '地图', exact: true }).click()
  await page.getByRole('button', { name: '适应', exact: true }).click()
  await page.getByTestId('board-node').first().focus()
  for (const theme of ['light', 'dark']) {
    await page.getByTestId('theme-toggle').first().click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      await page.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await page.getByRole('button', { name: '适应', exact: true }).click()
      await expect(page.getByTestId('board').locator('[data-selected=true]')).toHaveCount(1)
      await expect
        .poll(() =>
          page
            .getByTestId('board-node')
            .last()
            .evaluate((el) => el.getBoundingClientRect().right),
        )
        .toBeLessThanOrEqual(width)
      await page.screenshot({ path: resolve(evidence, theme + '-' + width + '.png') })
      const overflow = await page.evaluate(() =>
        Array.from(document.querySelectorAll('body *'))
          .filter(
            (el) => el.getBoundingClientRect().right > innerWidth && el.getBoundingClientRect().width > 0,
          )
          .map((el) => el.tagName + ' ' + el.className + ' ' + el.getBoundingClientRect().right)
          .slice(-14),
      )
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
        JSON.stringify(overflow),
      )
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: '适应', exact: true }).click()
  await page.getByRole('button', { name: '保存画布', exact: true }).click()
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'success')
}
async function assistant(page: Page) {
  await page.getByRole('button', { name: '创作工具', exact: true }).click()
  for (const name of ['AI 图片创作', 'AI 视频创作', '图片工作流', '视频翻拍', 'Hypit 视频复刻'])
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '画布助手', exact: true }).click({ timeout: 4000 })
  await expect(page.getByTestId('assistant-run-panel')).toBeVisible()
  await page.getByRole('button', { name: '折叠画布助手' }).click()
  await page.getByRole('button', { name: '展开画布助手' }).click()
  await page.screenshot({ path: resolve(evidence, 'assistant.png') })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '画布助手', exact: true })).toBeFocused()
}

type AccessTest = {
  browser: import('@playwright/test').Browser
  services: Awaited<ReturnType<typeof startWebServices>>
  cookie: string
  workspace: string
  blocked: string[]
}
async function readonlyAccess({ browser, services, cookie, workspace, blocked }: AccessTest) {
  const guest = await createSessionAccount(services.apiBase, 'read@example.test', 'read')
  const invite = await inviteMember(services.apiBase, cookie, workspace, guest.email, 'viewer')
  await acceptInvitation(services.apiBase, guest.cookie, invite)
  const page = await browser.newPage()
  await blockExternal(page, services.webBase, blocked)
  await page.goto(services.webBase + '/login')
  await page.getByTestId('login-email').fill(guest.email)
  await page.getByTestId('login-password').fill(permissionPasswords.changed)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(services.webBase + '/ic-001/canvas?workspaceId=' + workspace)
  await expect(page.getByTestId('board-node').first()).toBeVisible()
  for (const name of ['保存画布', '添加图片', '新建空白画布', '删除画布'])
    await expect(page.getByRole('button', { name, exact: true })).toBeDisabled()
  await page.close()
}

async function measure(page: Page) {
  await page.addInitScript(() => {
    const samples = { frames: [] as number[], tasks: [] as number[], input: [] as number[] }
    Object.assign(window, { boardSamples: samples })
    let last = performance.now()
    function draw(t: number) {
      if (t > last) samples.frames.push(t - last)
      last = t
      requestAnimationFrame(draw)
    }
    requestAnimationFrame(draw)
    new PerformanceObserver((list) =>
      samples.tasks.push(...list.getEntries().map((e) => e.duration)),
    ).observe({ type: 'longtask' })
    window.addEventListener('pointerdown', (e) => samples.input.push(performance.now() - e.timeStamp), true)
  })
}
async function metrics(page: Page) {
  const data = await page.evaluate(() => Reflect.get(window, 'boardSamples') as Record<string, number[]>)
  await writeFile(resolve(evidence, 'timing.json'), JSON.stringify(data))
}

async function exercises(page: Page) {
  const nodes = page.getByTestId('board-node')
  for (const kind of ['文本', '图片', '视频', '音频', '全景图', '导演台', '生成配置']) {
    await page.getByRole('button', { name: '添加' + kind, exact: true }).click()
    await expect(nodes).toHaveCount(3)
    await expect(nodes.last()).toBeFocused()
    await page.keyboard.press('Delete')
    await expect(nodes).toHaveCount(2)
    await page.keyboard.press('Control+z')
    await expect(nodes.last()).toBeFocused()
    await page.keyboard.press('Control+z')
    await expect(nodes).toHaveCount(2)
  }
  await page.reload()
  await expect(nodes).toHaveCount(2)
  const surface = page.getByTestId('board')
  await surface.click({ button: 'right', position: { x: 700, y: 250 } })
  await expect(page.getByRole('button', { name: '取消', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '取消', exact: true })).toHaveCount(0)
}
async function archive(page: Page) {
  const input = page.getByTestId('archive-file-input')
  await input.setInputFiles({ name: 'scene.zip', mimeType: 'application/zip', buffer: canvasArchive() })
  await page.getByTestId('archive-import-button').click()
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  await expect(page.getByTestId('board-node')).toHaveCount(6)
  await expect(page.getByTestId('board-edge')).toHaveCount(2)
  const pending = page.waitForEvent('download', { timeout: 10000 })
  await page.getByTestId('archive-export-button').click()
  const file = await pending
  assert.equal(await file.failure(), null)
  await input.setInputFiles({
    name: file.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: await readFile(await file.path()),
  })
  await page.getByTestId('archive-import-button').click()
  await expect(page.getByTestId('canvas-item')).toHaveCount(3)
  await expect(page.getByTestId('canvas-media-item')).toHaveCount(4)
}

async function failedList(page: Page, base: string, workspace: string) {
  const pattern = '**/api/ic/canvas/*/canvases'
  await page.route(
    pattern,
    (route) =>
      route.fulfill({
        status: 503,
        json: { status: 'error', code: 'OFFLINE', message: '画布列表暂时不可用' },
      }),
    { times: 1 },
  )
  await page.goto(base + '/ic-001/canvas?workspaceId=' + workspace)
  await expect(page.getByTestId('canvas-list-error')).toBeVisible()
  await page.getByTestId('canvas-refresh-button').click()
  await expect(page.getByTestId('canvas-list-error')).toHaveCount(0)
}
async function conflict(page: Page) {
  const detail = page.getByTestId('canvas-detail')
  const id = await detail.getAttribute('data-canvas-id')
  const version = await detail.getAttribute('data-version')
  const workspace = await page.getByTestId('canvas-archive-workbench').getAttribute('data-workspace-id')
  const path = new URL('/api/ic/canvas/' + workspace + '/canvases/' + id, page.url())
  const response = await page.request.patch(path.href, {
    headers: { Origin: path.origin },
    data: { expectedVersion: Number(version), name: '其他窗口已修改' },
  })
  assert.equal(response.status(), 200)
  await page.getByRole('button', { name: '添加文本', exact: true }).click()
  const failed = page.waitForResponse((r) => r.url().endsWith('/document') && r.request().method() === 'PUT')
  await page.getByRole('button', { name: '保存画布', exact: true }).click()
  assert.equal((await failed).status(), 412)
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'error')
  await expect(page.getByTestId('board-node')).toHaveCount(7)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByTestId('canvas-refresh-button').click({ timeout: 4000 })
  await expect(page.getByTestId('canvas-detail-name')).toHaveText('其他窗口已修改')
  await expect(page.getByTestId('board-node')).toHaveCount(6)
}
