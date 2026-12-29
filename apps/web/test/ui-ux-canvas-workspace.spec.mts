import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { create, owner } from './support/ic-005-services.mts'
import { login } from './support/qa-ica-browser.mts'

let services: Awaited<ReturnType<typeof startWebServices>>
test.beforeAll(async () => {
  services = await startWebServices()
})
test.afterAll(async () => {
  await services?.close()
})

async function inspectPanel(page: Page, label: string) {
  const button = page.getByRole('button', { name: label, exact: true })
  await button.press('Enter')
  const region = page.getByRole('region', { name: label })
  await expect(region).toBeFocused()
  await expect(region).toBeInViewport()
  const panel = page.getByRole('complementary', { name: '画布浏览与工具' })
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await expect(button).toBeInViewport({ ratio: 1 })
}

async function layers(page: Page, width: number) {
  const board = page.getByTestId('board')
  const search = page.getByRole('searchbox', { name: '查找画布节点' })
  const open = page.getByRole('button', { name: '展开图层' })
  if (width === 1440) {
    await expect(search).toBeInViewport()
    await page.getByRole('button', { name: '返回画布编辑区' }).click()
    await expect(board).toBeFocused()
    await expect(search).not.toBeInViewport()
  }
  await expect(open).toBeInViewport()
  await open.click()
  await expect(search).toBeInViewport()
  await search.fill('left')
  const results = page.getByRole('list', { name: '画布元素' }).getByRole('button')
  await expect(results).toHaveCount(1)
  await results.first().click()
  await expect(board.getByRole('article', { name: 'left' })).toBeFocused()
  await expect(board).toBeInViewport({ ratio: 0.98 })
  await expect(page.getByTestId('board-save')).toBeDisabled()
  if (width !== 1440) await open.click()
  await search.clear()
  await expect(results).toHaveCount(2)
  await search.press('Escape')
  await expect(board).toBeFocused()
}

test('UI-004 打开已有画布即编辑，画布库和节点工具不会把编辑区推离页面', async ({ page }, info) => {
  const blocked: string[] = []
  const writes: string[] = []
  const account = await owner(services.apiBase, 'studio-layout')
  const draft = await create(account, '分镜 · 海岸', true)
  const other = await create(account, '配乐', false)
  const base = services.webBase + '/ic-001/canvas?workspaceId=' + account.workspace
  await blockExternal(page, services.webBase, blocked)
  await login(page, services.webBase, account.headers.Cookie)
  page.on('request', (r) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(r.method())) writes.push(new URL(r.url()).pathname)
  })
  await page.goto(base + '&canvasId=' + draft.id)
  const board = page.getByTestId('board')
  await expect(page.getByTestId('board-node')).toHaveCount(2)
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(board).toBeInViewport({ ratio: 0.98 })
      await page.screenshot({
        path: info.outputPath(width + '-' + colorScheme + '.png'),
        animations: 'disabled',
        fullPage: true,
      })
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
      ).toBeLessThanOrEqual(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await inspectPanel(page, '画布库')
      await inspectPanel(page, '节点工具')
      await layers(page, width)
      await expect(board).toBeInViewport({ ratio: 0.98 })
    }
  }
  await page.getByRole('button', { name: '画布库', exact: true }).click()
  await page.getByTestId('canvas-item').filter({ hasText: '配乐' }).click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', other.id)
  await expect(board).toBeInViewport({ ratio: 0.98 })
  await expect(page.getByTestId('board-node')).toHaveCount(0)
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})

async function checkSidebar(page: Page, name: string) {
  const panel = page.getByRole('complementary', { name: '画布浏览与工具' })
  const overflow = await panel.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return Array.from(el.querySelectorAll('select,textarea,input,button,fieldset,label'))
      .filter((child) => {
        const box = child.getBoundingClientRect()
        return box.width && (box.left < rect.left - 1 || box.right > rect.right + 1)
      })
      .map((child) => [child.tagName, child.getAttribute('aria-label'), child.getBoundingClientRect().width])
  })
  await page.screenshot({ path: test.info().outputPath(name + '.png'), animations: 'disabled' })
  expect.soft(overflow).toEqual([])
  expect.soft(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
}

test('图层点击定位屏外节点，归档键盘入口与提示词选择不挤出侧栏', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const user = await owner(services.apiBase, 'studio-tools')
  const draft = await create(user, '镜头调度', true)
  await login(page, services.webBase, user.headers.Cookie)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + draft.id)
  const board = page.getByTestId('board')
  const right = board.getByRole('article', { name: 'right' })
  await expect(right).not.toBeInViewport()
  await page.getByRole('button', { name: '展开图层' }).click()
  await page.getByRole('list', { name: '画布元素' }).getByRole('button', { name: /right/ }).click()
  await expect(right).toBeFocused()
  await expect.soft(right).toBeInViewport({ ratio: 0.7 })
  await expect(page.getByTestId('board-save')).toBeDisabled()
  await expect(board).toHaveAttribute('data-view', /"k":1.25/)
  await page.screenshot({ path: test.info().outputPath('located.png') })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: '画布库', exact: true }).click()
  await checkSidebar(page, 'library')
  const zip = page.getByTestId('archive-file-input')
  await zip.focus()
  await expect(zip).toBeFocused()
  await expect.soft(page.getByText('选择 ZIP 文件', { exact: true })).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Enter')
  await (await chooser).setFiles([])
  await page.keyboard.press('Escape')
  await page.getByTestId('board-background').selectOption('dots')
  await expect(page.getByRole('button', { name: '节点工具', exact: true })).toBeDisabled()
  const save = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/document'))
  await page.getByTestId('board-save').click()
  const payload: unknown = (await save).postDataJSON()
  expect.soft(payload).toMatchObject({ document: { viewport: draft.document.viewport } })
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await page.getByRole('button', { name: '添加文本', exact: true }).click()
  await page.getByTestId('board-save').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v3')
  await page.getByRole('button', { name: '节点工具', exact: true }).click()
  await checkSidebar(page, 'tools')
  await page.getByTestId('canvas-node-generation').getByLabel('生成节点').selectOption({ index: 1 })
  await page.getByRole('button', { name: '从提示词库选择' }).click()
  await expect(page.getByLabel('搜索提示词')).toBeFocused()
  // Stress intrinsic select sizing with an offline display label, without choosing a profile.
  await page
    .getByTestId('canvas-node-generation')
    .getByLabel('模型档案')
    .evaluate((el) => {
      if (el instanceof HTMLSelectElement)
        el.add(new Option('合成档案 · ' + 'long-model-id-'.repeat(10), 'fixture'))
    })
  await checkSidebar(page, 'picker')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '从提示词库选择' })).toBeFocused()
  expect(blocked).toEqual([])
})

test('旧编辑入口恢复首稿并展示作品列表，手选后刷新不换稿', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const user = await owner(services.apiBase, 'studio-library')
  const first = await create(user, '夜色', false)
  const chosen = await create(user, '晨光', true)
  await login(page, services.webBase, user.headers.Cookie)
  const url = services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace
  const reads: string[] = []
  page.on('request', (req) => {
    if (/\/canvases\/[^/]+$/.test(req.url())) reads.push(req.url())
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(url)
  const items = page.getByTestId('canvas-item')
  await expect(items).toHaveCount(2)
  await expect(items.first()).toHaveAttribute('data-canvas-id', first.id)
  await expect(items.first()).toHaveAttribute('aria-current', 'true')
  await expect(items.first()).toBeInViewport()
  await expect(page.getByRole('button', { name: '新建空白画布' })).toBeInViewport()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', first.id)
  await expect(page.getByTestId('board')).toBeInViewport({ ratio: 0.98 })
  expect(reads.map((url) => url.split('/').at(-1))).toEqual([first.id])
  await page.screenshot({ path: test.info().outputPath('choose.png') })
  await page.getByTestId('canvas-item').filter({ hasText: '晨光' }).click()
  await expect(page.getByTestId('board-node')).toHaveCount(2)
  await expect(page).toHaveURL(url + '&canvasId=' + chosen.id)
  await page.reload()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', chosen.id)
  expect(blocked).toEqual([])
})

async function dropMedia(page: Page, file: string, mime: string) {
  const transfer = await page.evaluateHandle(
    async ({ file, mime }) => {
      const data = new DataTransfer()
      const blob = await (await fetch('/ic-003/fixtures/' + file)).blob()
      data.items.add(new File([blob], file, { type: mime }))
      return data
    },
    { file, mime },
  )
  const surface = page.getByTestId('board')
  const box = (await surface.boundingBox())!
  const index = await surface.getByRole('article').count()
  await surface.dispatchEvent('drop', {
    dataTransfer: transfer,
    clientX: box.x + 50 + index * 620,
    clientY: box.y + 155,
  })
  await expect(surface.getByRole('article', { name: file })).toBeVisible()
  await transfer.dispose()
}

async function inspectMedia(page: Page) {
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.getByRole('button', { name: '适应画布' }).click()
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      for (const node of await page.locator('[data-node]:not([data-kind="group"])').all()) {
        await expect(node).toBeInViewport({ ratio: 0.98 })
        await node.locator('header button').click({ trial: true, timeout: 3000 })
      }
      await page.screenshot({
        path: test.info().outputPath('media-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
    }
  }
}

test('混合媒体连线分组后仍能访问内层，收放保留选中和未保存内容', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const user = await owner(services.apiBase, 'studio-media')
  const draft = await create(user, '混剪', false)
  await login(page, services.webBase, user.headers.Cookie)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + draft.id)
  const board = page.getByTestId('board')
  await expect(board).toBeVisible()
  await dropMedia(page, 'mask-sample.png', 'image/png')
  await dropMedia(page, 'cfr30-sample.webm', 'video/webm')
  await dropMedia(page, 'pace-sample.wav', 'audio/wav')
  await expect(board.getByRole('img', { name: '音频波形' })).toBeVisible()
  await page.getByRole('button', { name: '适应画布' }).click()
  const nodes = page.getByTestId('board-node')
  await nodes.first().getByLabel('输出端口').dragTo(nodes.nth(1).getByLabel('输入端口'))
  await expect(page.getByTestId('board-edge')).toHaveCount(1)
  await board.press('Control+a')
  await board.press('Control+g')
  await expect(nodes).toHaveCount(4)
  const video = board.locator('video')
  const player = await video.elementHandle()
  await page.getByRole('button', { name: '返回画布编辑区' }).click()
  await page.getByRole('button', { name: '展开图层' }).click()
  await expect(page.getByRole('button', { name: '画布库', exact: true })).toBeDisabled()
  expect(await video.evaluate((el, previous) => el === previous, player)).toBe(true)
  await expect(
    page.getByRole('list', { name: '画布元素' }).getByRole('button', { pressed: true }),
  ).toHaveCount(1)
  await inspectMedia(page)
  await nodes.first().locator('header button').click()
  await expect(page.getByRole('dialog', { name: '节点属性' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('board-edge')).toHaveCount(1)
  expect(blocked).toEqual([])
})
