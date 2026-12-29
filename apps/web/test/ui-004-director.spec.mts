import { expect, test, type Page } from '@playwright/test'
import { deferred } from '../../api/test/support/worker-platform-proxy.mts'
import { login, withAssistant } from './support/qa-ica-browser.mts'

async function checkFocus(page: Page, focusShot: string) {
  const overlay = page.getByTestId('director-overlay')
  const close = page.getByTestId('director-close')
  const trigger = page.getByTestId('canvas-director-new')
  const stage = page.getByTestId('director-stage')
  const batch = overlay.getByRole('button', { name: /批量截图/ })
  const model = deferred()
  await page.route(
    (url) => url.pathname === '/api/ic/director/actor',
    async (route) => {
      expect(route.request().method()).toBe('POST')
      await model.promise
      await route.fallback()
    },
    { times: 1 },
  )
  try {
    await trigger.press('Enter')
    await expect(close).toBeFocused()
    await expect(page.getByTestId('director-stage-canvas')).toBeVisible()
    await expect(stage).toHaveAttribute('data-ready', 'false')
    await page.keyboard.press('Shift+Tab')
    await expect(overlay.locator(':focus')).toHaveCount(1)
    await expect(close).not.toBeFocused()
    await expect(batch).toBeFocused()
    await expect(batch).toBeDisabled()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'idle')
  } finally {
    model.resolve()
  }
  await expect(stage).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('director-capture')).toBeEnabled()
  await expect(batch).toBeEnabled()
  await expect(batch).toBeFocused()
  await page.screenshot({ path: focusShot, animations: 'disabled' })
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(batch).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByTestId('director-capture')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(overlay.getByRole('button', { name: '保存工程与机位' })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.getByTestId('archive-export-button').evaluate((el) => el.focus())
  await expect(close).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(overlay).toHaveCount(0)
  await expect(trigger).toBeFocused()
}
test('IC-005 导演台隔离背景导出，循环焦点，返回原入口', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('stage')
    await login(page, origin, group.account.cookie)
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    await page.getByRole('button', { name: '新建空白画布' }).click()
    await expect(page.getByTestId('canvas-version')).toHaveText('v1')
    const exports: string[] = []
    await page.route('**/archive', async (route) => {
      exports.push(route.request().method())
      await route.abort()
    })
    const trigger = page.getByTestId('canvas-director-new')
    for (const theme of ['light', 'dark']) {
      for (let n = 0; n < 3 && (await page.locator('html').getAttribute('data-theme')) !== theme; n++)
        await page.getByTestId('theme-toggle').first().click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await checkFocus(page, info.outputPath(theme + '-keyboard.png'))
      await trigger.click()
      const overlay = page.getByTestId('director-overlay')
      await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
      for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
        await expect.poll(() => overlay.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
        await page.screenshot({ path: info.outputPath(theme + '-' + width + '.png'), animations: 'disabled' })
      }
      await page.getByTestId('archive-export-button').evaluate((el) => el.focus())
      await expect(page.getByTestId('director-close')).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(trigger).toBeFocused()
    }
    await expect(page.getByTestId('canvas-version')).toHaveText('v1')
    await trigger.press('Enter')
    await page.getByRole('button', { name: '保存工程与机位' }).click()
    await expect(page.getByTestId('director-capture-status')).toContainText('已保存')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('canvas-version')).toHaveText('v2')
    await expect(page.getByTestId('canvas-director-director-1')).toBeFocused()
    expect(exports).toEqual([])
  })
})

async function expectSelection(page: Page, text: string) {
  const stage = page.getByTestId('director-stage')
  await expect(stage.locator('header').getByText(text, { exact: true })).toBeVisible()
  await expect(
    stage.getByRole('complementary', { name: '场景与素材' }).getByText(text, { exact: true }),
  ).toBeVisible()
}

async function openObjects(page: Page, run: () => Promise<void>) {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('objects')
    await login(page, origin, group.account.cookie)
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    await page.getByRole('button', { name: '新建空白画布' }).click()
    await expect(page.getByTestId('canvas-version')).toHaveText('v1')
    await page.getByTestId('canvas-director-new').click()
    await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
    await run()
  })
}

async function reopenObjects(page: Page) {
  await page.getByRole('button', { name: '保存工程与机位' }).click()
  await expect(page.getByTestId('director-capture-status')).toContainText('已保存')
  await page.getByTestId('director-close').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await page.reload()
  await page.getByTestId('canvas-director-director-1').click()
  await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
}

test('IC-DIR/06 六种几何体可独立变换、着色、复制并随画布重开', async ({ page }, info) => {
  await openObjects(page, async () => {
    const editor = page.getByTestId('director-edit-object')
    const stage = page.getByTestId('director-stage-canvas')
    const image = () => stage.evaluate((el: HTMLCanvasElement) => el.toDataURL())
    for (const shape of ['立方体', '球体', '圆柱体', '环状体', '圆锥', '棱锥']) {
      const before = await image()
      await page.getByRole('button', { name: '添加' + shape, exact: true }).click({ timeout: 5000 })
      await expect(editor.locator('option:checked')).toHaveText(shape + ' 1')
      await expect.poll(async () => (await image()) !== before).toBe(true)
    }
    await stage.screenshot({ path: info.outputPath('shapes.png') })
    const original = await editor.inputValue()
    await page.getByTestId('director-position-x').fill('1.75')
    await page.getByTestId('director-rotation-y').fill('35')
    await page.getByTestId('director-scale-z').fill('1.2')
    await page.getByTestId('director-object-color').fill('#aabbcc')
    await page.getByRole('button', { name: '复制所选', exact: true }).click()
    const copy = await editor.inputValue()
    expect(copy).not.toBe(original)
    await page.getByTestId('director-object-color').fill('#aa0044')
    await reopenObjects(page)
    await expect(editor.locator('option')).toHaveCount(8)
    await editor.selectOption(original)
    await expect(page.getByTestId('director-position-x')).toHaveValue('1.75')
    await expect(page.getByTestId('director-rotation-y')).toHaveValue('35')
    await expect(page.getByTestId('director-scale-z')).toHaveValue('1.2')
    await expect(page.getByTestId('director-object-color')).toHaveValue('#aabbcc')
    await editor.selectOption(copy)
    await expect(page.getByTestId('director-object-color')).toHaveValue('#aa0044')
    await expect(page.getByTestId('director-capture')).toBeEnabled()
  })
})

test('IC-DIR/07 视口与列表同步，混合组移动、锁定和隐藏随工程重开', async ({ page }, info) => {
  await openObjects(page, async () => {
    const by = (id: string) => page.getByTestId(id)
    const button = (name: string) => by('director-overlay').getByRole('button', { name, exact: true })
    const stage = by('director-stage-canvas')
    const editor = by('director-edit-object')
    await button('添加立方体').click()
    const box = await editor.inputValue()
    const clickAt = async (x: number, y: number) => {
      const size = await stage.boundingBox()
      await stage.click({ position: { x: x * size!.width, y: y * size!.height } })
    }
    await clickAt(0.5, 0.47)
    await expect(editor).toHaveValue('char_1')
    await clickAt(0.37, 0.65)
    await expect(editor).toHaveValue(box)
    await page.getByLabel('对象名称', { exact: true }).fill('合成展台')
    await button('重命名').click()
    const search = page.getByLabel('搜索场景对象')
    await search.fill('展台')
    await expect(by('director-object-char_1')).toHaveCount(0)
    await search.clear()
    await page.getByLabel('多选角色 1').check()
    await button('编组').click()
    await page.getByLabel('平移 X').fill('0.5')
    await button('移动所选').click()
    await editor.selectOption(box)
    await expect(by('director-position-x')).toHaveValue('-0.5')
    await button('锁定所选').click()
    await by('director-object-char_1').getByRole('button').click()
    await button('移动所选').click()
    await expect(by('director-position-x')).toHaveValue('1')
    await button('隐藏所选').click()
    await reopenObjects(page)
    await by('director-object-char_1').getByRole('button').click()
    await expectSelection(page, '已选 2 项')
    await expect(by('director-object-char_1')).toContainText('隐藏')
    await expect(by('director-object-' + box)).toContainText('锁定')
    await expect(by('director-object-' + box)).toContainText('合成展台')
    await button('显示所选').click()
    await button('解锁所选').click()
    await button('解组').click()
    await editor.selectOption(box)
    await expect(by('director-position-x')).toHaveValue('-0.5')
    await by('director-object-' + box).scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('objects.png') })
    await checkCameraMarker(page, clickAt, info.outputPath('overview.png'))
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() => by('director-overlay').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  })
})

async function checkCameraMarker(page: Page, clickAt: (x: number, y: number) => Promise<void>, path: string) {
  const by = (id: string) => page.getByTestId(id)
  const stage = by('director-stage-canvas')
  const button = (name: string) => by('director-overlay').getByRole('button', { name, exact: true })
  await by('director-add-camera').click()
  await by('director-camera-cam_1').click()
  await by('director-view-overview').click()
  await clickAt(20 / 960, 520 / 540)
  await expect(by('director-view-status')).toHaveAttribute('data-view', 'director')
  await expect(by('director-camera-cam_2')).toHaveAttribute('data-active', 'true')
  await stage.screenshot({ path: path })
  await button('隐藏所选').click()
  await expect(by('director-object-camera-cam_2')).toContainText('标记隐藏')
  await expect(by('director-camera-cam_2')).toHaveAttribute('data-active', 'true')
  await button('删除所选').click()
  await expect(by('director-camera-cam_2')).toHaveCount(0)
  await expect(by('director-camera-cam_1')).toHaveAttribute('data-active', 'true')
  await expect(by('director-capture')).toBeEnabled()
}

test('IC-DIR/07 视口点选导入模型，隐藏后画布成图仅保留可见道具', async ({ page }, info) => {
  const { fbx, materialPixels } = await import('./support/ic-005-color-panels.mts')
  await openObjects(page, async () => {
    const by = (id: string) => page.getByTestId(id)
    await by('director-asset-panel').getByRole('button', { name: '添加立方体' }).click()
    await by('director-object-color').fill('#ff0000')
    await by('director-local-file').setInputFiles({
      name: 'panels.fbx',
      mimeType: 'application/octet-stream',
      buffer: fbx,
    })
    await expect(by('director-load-status')).toHaveAttribute('data-state', 'ok')
    const stage = by('director-stage-canvas')
    await expect
      .poll(async () => (await materialPixels(page, 'director-stage-canvas')).green)
      .toBeGreaterThan(300)
    const point = await stage.evaluate((el: HTMLCanvasElement) => {
      const { width, height } = el
      const { data } = el.getContext('2d')!.getImageData(0, 0, width, height)
      const hits = []
      for (let i = 0; i < data.length; i += 4) {
        if (data[i]! < 40 && data[i + 1]! > 80 && data[i + 2]! < 40) hits.push(i / 4)
      }
      const pixel = hits[Math.floor(hits.length / 2)]!
      return {
        x: ((pixel % width) / width) * el.clientWidth,
        y: (Math.floor(pixel / width) / height) * el.clientHeight,
      }
    })
    await stage.click({ position: point })
    await expect(by('director-edit-object')).toHaveValue('model_1')
    await by('director-asset-panel').getByRole('button', { name: '隐藏所选' }).click()
    await by('director-capture').click()
    await expect(by('director-capture-status')).toHaveAttribute('data-state', 'ok')
    await by('director-close').click()
    const id = 'graph-image-director-shot-1'
    await expect(by(id)).toBeVisible()
    const picture = await materialPixels(page, id)
    expect(picture.green).toBe(0)
    expect(picture.red).toBeGreaterThan(300)
    await by(id).screenshot({ path: info.outputPath('visible-only.png') })
  })
})

test('IC-DIR/05 四种群众阵列实时布局，取消、过界不写，确认只生成一组', async ({ page }, info) => {
  await openObjects(page, async () => {
    const stage = page.getByTestId('director-stage')
    const open = page.getByRole('button', { name: '添加群众阵列' })
    const field = (name: string) => page.getByLabel(name, { exact: true })
    const preview = page.getByTestId('crowd-preview')
    const confirm = page.getByRole('button', { name: '确认添加群众' })
    const revision = await stage.getAttribute('data-revision')
    await open.click({ timeout: 5000 })
    await expect(preview).toContainText('共 9 人')
    await expect(field('群众间距')).toHaveValue('1.2')
    await field('群众行数').fill('2')
    await expect(preview.locator('circle')).toHaveCount(6)
    const layouts = new Set<string>()
    for (const layout of ['矩形', '圆形', '弧形', '队列']) {
      await field('排列方式').selectOption({ label: layout })
      if (layout !== '矩形') await field('群众人数').fill('6')
      const points = await preview
        .locator('circle')
        .evaluateAll((nodes) => nodes.map((n) => [n.getAttribute('cx'), n.getAttribute('cy')]))
      expect(new Set(points.map((p) => p.join(','))).size).toBe(6)
      layouts.add(JSON.stringify(points))
    }
    expect(layouts.size).toBe(4)
    await page.getByRole('button', { name: '取消阵列' }).click()
    await expect(stage).toHaveAttribute('data-revision', revision!)
    await expect(stage).toHaveAttribute('data-objects', '1')
    await open.click()
    for (const [label, value] of [
      ['群众行数', '0'],
      ['群众行数', '1.5'],
      ['群众间距', '0'],
      ['群众间距', '11'],
    ] as const) {
      await field(label).fill(value)
      await expect(confirm).toBeDisabled()
      await expect(page.getByTestId('crowd-error')).toBeVisible()
      await field(label).fill('1')
    }
    await field('群众行数').fill('12')
    await field('群众列数').fill('12')
    await expect(confirm).toBeDisabled()
    await expect(page.getByTestId('crowd-error')).toContainText('127')
    await expect(stage).toHaveAttribute('data-revision', revision!)
    await field('群众行数').fill('2')
    await field('群众列数').fill('3')
    await page.getByTestId('crowd-form').screenshot({ path: info.outputPath('preview.png') })
    await confirm.click()
    await expect(stage).toHaveAttribute('data-objects', '7')
    await expect(stage).toHaveAttribute('data-revision', String(Number(revision) + 1))
    await expectSelection(page, '已选 6 项')
    await expect(preview).toHaveCount(0)
    await expect(page.getByTestId('director-position-x')).toHaveValue('-1')
    await expect(page.getByTestId('director-position-z')).toHaveValue('1.5')
    await page.getByTestId('director-stage-canvas').screenshot({ path: info.outputPath('six.png') })
  })
})

for (const scenario of ['整组与单人', '随机结果', '近上限'] as const) {
  test('IC-DIR/05 群众' + scenario + '保存重开与取景', async ({ page }, info) => {
    const { checkCrowd } = await import('./support/ic-dir-crowd.mts')
    const { observeActor } = await import('./support/ic-dir-actor.mts')
    const verifyLoad = observeActor(page)
    await openObjects(page, async () => {
      await checkCrowd(
        page,
        scenario,
        async () => {
          await verifyLoad()
          await reopenObjects(page)
        },
        info,
      )
      await verifyLoad()
    })
  })
}

for (const count of [6, 120]) {
  test('IC-DIR/05 缺模时 ' + count + ' 人阵列自动保存并隔离单人修改', async ({ page }) => {
    const { checkCrowdAutosave } = await import('./support/ic-dir-crowd.mts')
    let attempts = 0
    await page.route(
      (url) => url.pathname === '/api/ic/director/actor',
      async (route) => {
        attempts++
        await route.fulfill({ status: 503 })
      },
    )
    await openObjects(page, async () => {
      await checkCrowdAutosave(page, count)
      expect(attempts).toBe(2)
    })
  })
}
