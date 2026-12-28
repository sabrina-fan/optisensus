import './support/ic-005-video.mts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { directorServices, owner, create, type Owner } from './support/ic-005-services.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { parseCanvas, asRecord } from '../lib/canvas-archive-wire.ts'
import { defaultProject } from '../app/ic-005/director-lab/project.ts'
import { orbitProject } from '../app/ic-005/director-lab/staged-shots.ts'
import { installDirectorLab } from './support/ic-005-director-lab-runner.mts'
const activeHarness = installDirectorLab()

test('IC-DIR-SHOT 环绕暂存不改变机位，回写选中的拍摄快照，重开保留顺序', { timeout: 90000 }, async (t) => {
  const harness = activeHarness()
  const { context, page, blocked } = await harness.openPage()
  t.after(() => context.close())
  const by = (id: string) => page.getByTestId(id)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click({ timeout: 4000 })
  await expect(by('director-lab')).toHaveAttribute('data-hydrated', 'true')
  await by('director-open').click()
  await expect(by('director-stage')).toHaveAttribute('data-ready', 'true')
  await by('director-position-x').fill('0.4')
  const prior = await by('camera-spec').textContent()
  await click('环绕四方位')
  const shots = by('pending-shot')
  await expect(shots).toHaveCount(4, { timeout: 20000 })
  await expect(by('graph-summary')).toHaveAttribute('data-shots', '0')
  const hashes = await shots.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-sha256')))
  assert.equal(new Set(hashes).size, 4)
  assert.equal(await by('camera-spec').textContent(), prior)
  await click('放大 90°')
  await expect(by('pending-preview')).toBeVisible()
  await click('收起大图')
  await by('camera-fov').fill('37')
  await shots.nth(1).getByRole('checkbox').check()
  await shots.nth(3).getByRole('checkbox').check()
  await page.screenshot({ path: harness.screenshotPath('orbit-picks.png') })
  await click('写回所选（2）')
  await expect(by('graph-summary')).toHaveAttribute('data-shots', '2')
  await expect(shots).toHaveCount(2)
  await click('暂存当前机位')
  await expect(shots).toHaveCount(3)
  await click('清空暂存')
  await expect(shots).toHaveCount(0)
  await click('环绕十二方位')
  await expect(shots).toHaveCount(12, { timeout: 30000 })
  await expect(shots.last()).toContainText('330°')
  await click('删除 330°')
  await expect(shots).toHaveCount(11)
  await page.reload()
  await expect(by('graph-summary')).toHaveAttribute('data-shots', '2')
  for (const [i, hash] of [hashes[1], hashes[3]].entries()) {
    assert.equal(await by('graph-node-director-shot-' + (i + 1)).getAttribute('data-sha256'), hash)
  }
  await by('director-open').click()
  await expect(shots).toHaveCount(0)
  await expect(by('camera-fov')).toHaveValue('37')
  assert.deepEqual(blocked, [])
})

test('环绕近垂直机位按极角下限取景，保持半径和等分顺序', () => {
  const project = defaultProject()
  const cam = project.cameras[0]!
  cam.transform.position = [0, 7.2, 0]
  for (const angle of [0, 30, 90, 180, 270, 330]) {
    const view = orbitProject(project, angle).cameras[0]!
    const [x, y, z] = view.transform.position
    assert.ok(Math.abs(Math.hypot(x, y - 1.2, z) - 6) < 1e-9)
    assert.ok(Math.abs(Math.acos((y - 1.2) / 6) - 0.35) < 1e-9)
    assert.ok(Math.abs((((Math.atan2(x, z) * 180) / Math.PI + 360) % 360) - angle) < 1e-8)
    assert.equal(view.fov, cam.fov)
    assert.equal(view.aspectRatio, cam.aspectRatio)
  }
  assert.deepEqual(cam.transform.position, [0, 7.2, 0])
})

async function readScene(user: Owner, id: string) {
  const response = await fetch(user.base + '/' + id, { headers: user.headers })
  assert.equal(response.status, 200)
  const canvas = parseCanvas(asRecord(await response.json())?.canvas)
  assert.ok(canvas)
  return canvas
}

async function startDirector(page: Page, web: string, user: Owner) {
  const by = (id: string) => page.getByTestId(id)
  await page.goto(web + '/login')
  await by('login-email').fill(user.email)
  await by('login-password').fill(permissionPasswords.changed)
  await by('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(web + '/ic-001/canvas')
  await by('canvas-item').filter({ hasText: '环绕画布' }).click()
  await by('canvas-director-new').click()
  await expect(by('director-stage')).toHaveAttribute('data-ready', 'true')
}

async function openShotCanvas(t: TestContext) {
  const services = await directorServices()
  t.after(() => services.close())
  const user = await owner(services.apiBase, 'orbit')
  const prior = await create(user, '环绕画布', false)
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 1100 } })
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await startDirector(page, services.webBase, user)
  return { page, user, prior, blocked }
}

test(
  'IC-DIR-SHOT 同画布四向写回后追加十二向中的两张，重开保留六张图与来源',
  { timeout: 105000 },
  async (t) => {
    const { page, user, prior, blocked } = await openShotCanvas(t)
    await page.getByTestId('director-add-character').click()
    await page.getByTestId('camera-fov').fill('34')
    await expect(page.getByTestId('director-save-status')).toContainText('已保存')
    const initial = await readScene(user, prior.id)
    const pending = page.getByTestId('pending-shot')
    const hashes: string[] = []
    for (const [name, count, selected] of [
      ['环绕四方位', 4, 4],
      ['环绕十二方位', 12, 2],
    ] as const) {
      await page.getByRole('button', { name }).click()
      await expect(pending).toHaveCount(count, { timeout: 30000 })
      for (let index = 0; index < selected; index++) {
        const shot = pending.nth(index)
        await shot.getByRole('checkbox').check()
        hashes.push((await shot.getAttribute('data-sha256'))!)
      }
      const saved = page.waitForResponse(
        (r) => r.request().method() === 'PUT' && r.url().endsWith('/document'),
      )
      await page.getByRole('button', { name: '写回所选（' + selected + '）' }).click()
      assert.equal((await saved).status(), 200)
      await expect(pending).toHaveCount(count - selected)
    }
    const final = await readScene(user, prior.id)
    assert.equal(final.version, initial.version + 2)
    assert.equal(final.document.edges.length, 6)
    await page.reload()
    await page.getByTestId('canvas-item').filter({ hasText: prior.name }).click()
    for (const [i, hash] of hashes.entries()) {
      const node = page.getByTestId('graph-node-director-shot-' + (i + 1))
      await expect(node).toHaveAttribute('data-sha256', hash)
      await expect(node).toHaveAttribute('data-width', '1280')
      await expect(node).toHaveAttribute('data-height', '720')
    }
    assert.deepEqual(blocked, [])
  },
)

test('正式画布取消不留暂存，写入失败保留快照，重试两张仅生成一版', { timeout: 105000 }, async (t) => {
  const { page, user, prior, blocked } = await openShotCanvas(t)
  const by = (id: string) => page.getByTestId(id)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const shots = by('pending-shot')
  await button('环绕十二方位').click()
  await button('取消取景').click({ timeout: 4000 })
  await expect(by('director-capture-status')).toContainText('已取消')
  await expect(shots).toHaveCount(0)
  await button('环绕四方位').click()
  await expect(shots).toHaveCount(4)
  await by('camera-fov').fill('36')
  await shots.nth(0).getByRole('checkbox').check()
  await shots.nth(2).getByRole('checkbox').check()
  const hashes = await shots.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-sha256')))
  const save = button('写回所选（2）')
  await page.route(
    '**/document',
    (route) => route.fulfill({ status: 503, json: { code: 'STORAGE_UNAVAILABLE', message: '测试失败' } }),
    { times: 1 },
  )
  await save.click()
  await expect(by('director-capture-status')).toHaveAttribute('data-state', 'error')
  await expect(shots).toHaveCount(4)
  assert.equal((await readScene(user, prior.id)).version, prior.version)
  await save.evaluate((node) => {
    const el = node as HTMLButtonElement
    el.click()
    el.click()
  })
  await expect(by('director-capture-status')).toHaveAttribute('data-state', 'ok')
  await verifySnapshots(user, prior, hashes)
  await expect(by('camera-fov')).toHaveValue('36')
  await expect(shots).toHaveCount(2)
  assert.deepEqual(blocked, [])
})

async function verifySnapshots(
  user: Owner,
  prior: { id: string; version: number },
  hashes: (string | null)[],
) {
  const saved = await readScene(user, prior.id)
  assert.equal(saved.version, prior.version + 1)
  assert.equal(saved.document.edges.length, 2)
  const images = saved.document.nodes.filter((n) => n.type === 'image')
  assert.deepEqual(
    images.map((n) => n.metadata.orbitAngle),
    [0, 180],
  )
  assert.deepEqual(
    images.map((n) => n.metadata.sha256),
    [hashes[0], hashes[2]],
  )
  assert.deepEqual(
    images.map((n) => asRecord(n.metadata.sourceCamera)?.fov),
    [45, 45],
  )
  assert.ok(images.every((n) => Array.isArray(n.metadata.sourceAssets) && n.metadata.sourceAssets.length))
}

test('IC-DIR-MOTION 角色道具和机位同场预览，重开定位后截图保留时间和镜头', { timeout: 110000 }, async (t) => {
  const services = await directorServices()
  t.after(() => services.close())
  const user = await owner(services.apiBase, 'motion')
  const prior = await create(user, '环绕画布', false)
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(6500)
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await startDirector(page, services.webBase, user)
  const by = (id: string) => page.getByTestId(id)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const scrub = page.getByLabel('分镜播放头')
  await animateStage(page)
  const pixels = () => by('director-stage-canvas').evaluate((node) => (node as HTMLCanvasElement).toDataURL())
  const middle = await pixels()
  await click('播放分镜')
  await expect(scrub).toHaveValue('60')
  assert.notEqual(await pixels(), middle)
  await click('保存工程与机位')
  await expect(by('director-capture-status')).toContainText('已保存')
  await page.reload()
  await by('canvas-item').filter({ hasText: '环绕画布' }).click()
  await by('canvas-director-director-1').click()
  await expect(by('director-stage')).toHaveAttribute('data-ready', 'true')
  await scrub.fill('30')
  await expect(by('director-position-x')).toHaveValue('1')
  assert.equal(await pixels(), middle)
  await by('motion-panel').scrollIntoViewIfNeeded()
  await page.screenshot({ path: '.cache/ic-005/motion.png' })
  await checkManualKeys(page)
  assert.equal(await pixels(), middle)
  await by('director-capture').click()
  await expect(by('director-capture-status')).toHaveAttribute('data-state', 'ok')
  const saved = await readScene(user, prior.id)
  const shot = saved.document.nodes.find((n) => n.type === 'image')!
  assert.equal(shot.metadata.sourceFrame, 30)
  assert.equal(asRecord(shot.metadata.sourceCamera)?.fov, 55)
  const project = asRecord(saved.document.nodes.find((n) => n.type === 'director')!.metadata.directorProject)
  const keys = asRecord(project?.timeline)?.keys
  assert.ok(Array.isArray(keys))
  assert.equal(keys.length, 3)
  await checkMotionCurves(page)
  assert.deepEqual(blocked, [])
})

async function animateStage(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const scrub = page.getByLabel('分镜播放头')
  const duration = page.getByLabel('时长（秒）')
  await duration.fill('2')
  await click('设置时长')
  await scrub.fill('60')
  await page.getByLabel('自动关键帧').check()
  await by('director-position-x').fill('2')
  await by('camera-fov').fill('65')
  await click('添加立方体')
  await by('director-rotation-y').fill('90')
  await page.getByLabel('自动关键帧').uncheck()
  await scrub.fill('30')
  await expect(by('camera-fov')).toHaveValue('55')
  await expect(by('director-rotation-y')).toHaveValue('45')
  await duration.fill('1')
  await click('设置时长')
  await expect(page.getByText(/缩短后会丢失关键帧/)).toBeVisible()
  await expect(scrub).toHaveAttribute('max', '60')
  await by('director-edit-object').selectOption('char_1')
  await expect(by('director-position-x')).toHaveValue('1')
}

async function checkManualKeys(page: Page) {
  const panel = page.getByTestId('motion-panel')
  const scrub = panel.getByLabel('分镜播放头')
  const click = (name: string) => panel.getByRole('button', { name, exact: true }).click()
  const loop = panel.getByLabel('循环播放')
  await loop.check()
  await scrub.fill('58')
  await click('播放分镜')
  await expect.poll(async () => Number(await scrub.inputValue())).toBeLessThan(50)
  await click('暂停分镜')
  await loop.uncheck()
  await scrub.fill('30')
  const x = panel.getByLabel('关键帧位置X')
  await x.fill('3')
  await click('添加关键帧')
  await panel.getByLabel('速度').selectOption('ease-in')
  await panel.getByLabel('目标帧').fill('40')
  await click('复制帧')
  await expect(scrub).toHaveValue('40')
  await panel.getByLabel('目标帧').fill('60')
  await click('移动帧')
  await expect(page.getByText('此处已有关键帧')).toBeVisible()
  await panel.getByLabel('目标帧').fill('45')
  await click('移动帧')
  await expect(scrub).toHaveValue('45')
  await click('删除关键帧')
  await scrub.fill('30')
  await click('删除关键帧')
  await expect(x).toHaveValue('1')
}

async function checkMotionCurves(page: Page) {
  const panel = page.getByTestId('motion-panel')
  const scrub = panel.getByLabel('分镜播放头')
  const speed = panel.getByLabel('速度')
  await expect(panel.getByRole('button', { name: /分镜轨道/ })).toHaveCount(3)
  for (const [curve, positions] of [
    ['ease-in', [0, 0.18693, 0.63071, 1.24372, 2]],
    ['ease-out', [0, 0.75628, 1.36929, 1.81307, 2]],
    ['ease-in-out', [0, 0.25832, 1, 1.74168, 2]],
    ['linear', [0, 0.5, 1, 1.5, 2]],
  ] as const) {
    await scrub.fill('60')
    await speed.selectOption(curve)
    for (const [index, expected] of positions.entries()) {
      await scrub.fill(String(index * 15))
      const x = Number(await page.getByTestId('director-position-x').inputValue())
      assert.ok(Math.abs(x - expected) < 0.00001, `${curve} 第 ${index * 15} 帧人物 X 为 ${x}`)
      await expect(page.getByTestId('camera-fov')).toHaveValue(String(45 + index * 5))
    }
  }
}
