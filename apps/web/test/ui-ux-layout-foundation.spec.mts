import { expect, test, type Locator, type Page } from '@playwright/test'
import { assertPageHealthy } from './support/ui-001-layout-audit.mts'
import { mount } from './ui-ux-layout-mount.mts'

test.use({ hasTouch: true, reducedMotion: 'reduce' })

async function capture(page: Page, scene: string) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value
      }, theme)
      await page.screenshot({
        path: test.info().outputPath(scene + '-' + width + '-' + theme + '.png'),
        fullPage: true,
      })
      await assertPageHealthy(page, scene + ' ' + width, theme)
    }
  }
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('目标布局节点不可见')
  return box
}

async function expectOrdered(locators: readonly Locator[], axis: 'x' | 'y') {
  const boxes = await Promise.all(locators.map(boxOf))
  for (let index = 1; index < boxes.length; index++) {
    const previous = boxes[index - 1]!
    const current = boxes[index]!
    const end = axis === 'x' ? previous.x + previous.width : previous.y + previous.height
    const start = axis === 'x' ? current.x : current.y
    expect(end).toBeLessThanOrEqual(start + 2)
  }
}

const expectVertical = (locators: readonly Locator[]) => expectOrdered(locators, 'y')
const expectHorizontal = (locators: readonly Locator[]) => expectOrdered(locators, 'x')

async function openEmbeddedLayout(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mount(page, 'embedded')
  const root = page.getByTestId('embedded-root')
  await expect(root).toBeVisible()
  await expect(root).toHaveAttribute('data-mode', 'embedded')
  await expect(root).toHaveAttribute('data-container', 'none')
  await expect(root).toHaveAttribute('data-caller', 'kept')
  expect(await root.evaluate((el) => el.classList.contains('caller-embedded'))).toBe(true)
  expect(await root.evaluate((el) => getComputedStyle(el).containerType)).toBe('normal')
  expect(await root.evaluate((el) => getComputedStyle(el).paddingTop)).toBe('13px')
  expect(await root.evaluate((el) => getComputedStyle(el).fontSize)).toBe('19px')

  const main = root.locator('[data-workspace-main]')
  await expect(main).toHaveCount(1)
  const frame = root.locator('[data-layout]')
  expect(await frame.evaluate((el) => getComputedStyle(el).rowGap)).toBe('0px')
  expect(await main.evaluate((el) => getComputedStyle(el).paddingTop)).toBe('0px')
  expect(await main.evaluate((el) => getComputedStyle(el).overflowY)).toBe('visible')
  expect(await main.evaluate((el) => getComputedStyle(el).fontSize)).toBe('19px')
  expect(await main.evaluate((el) => getComputedStyle(el).overflowWrap)).toBe('normal')
  expect(await main.evaluate((el) => getComputedStyle(el).fontVariantNumeric)).toBe('normal')
  const input = page.getByLabel('嵌入输入')
  expect(await input.evaluate((el) => getComputedStyle(el).fontSize)).toBe('19px')
  await expect(page.getByRole('main')).toHaveCount(1)
  await expect(page.getByRole('region', { name: '嵌入工作区' })).toHaveCount(0)
  await expect(root.locator('section[aria-label="嵌入工作区"]')).toHaveCount(0)
  await page.addStyleTag({
    content: `
      [data-testid="container-probe"] { color: rgb(1, 2, 3); }
      @container workspace (min-width: 1px) {
        [data-testid="container-probe"] { color: rgb(4, 5, 6); }
      }
    `,
  })
  const probe = page.getByTestId('container-probe')
  return { root, main, probe, input }
}

test('嵌入布局透传根属性，不自作主张改字体、滚动、容器和 landmark，切换不重挂', async ({ page }) => {
  const { root, main, probe, input } = await openEmbeddedLayout(page)
  expect(await probe.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(1, 2, 3)')
  await input.fill('嵌入草稿')
  await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 3))
  await input.focus()
  const node = await input.elementHandle()
  if (!node) throw new Error('嵌入输入未挂载')
  await page.getByRole('button', { name: '切换变体' }).evaluate((el: HTMLButtonElement) => el.click())
  await expect(root.locator('[data-layout="editor"]')).toHaveCount(1)
  expect(await node.evaluate((el) => el.isConnected)).toBe(true)
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('嵌入草稿')
  expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([1, 3])
  await page.getByRole('button', { name: '切换容器' }).evaluate((el: HTMLButtonElement) => el.click())
  await expect(root).toHaveAttribute('data-container', 'workspace')
  expect(await root.evaluate((el) => getComputedStyle(el).containerType)).toBe('inline-size')
  expect(await probe.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(4, 5, 6)')
  expect(await main.evaluate((el) => getComputedStyle(el).fontSize)).toBe('19px')
  expect(await main.evaluate((el) => getComputedStyle(el).overflowWrap)).toBe('normal')
  expect(await node.evaluate((el) => el.isConnected)).toBe(true)
  await expect(input).toBeFocused()
  await capture(page, 'embedded')
  await expect(root).toHaveAttribute('data-mode', 'embedded')
  await expect(root).toHaveAttribute('data-container', 'workspace')
  await expect(input).toHaveValue('嵌入草稿')
  expect(await node.evaluate((el) => el.isConnected)).toBe(true)
  await expect(input).toBeFocused()
})

async function openPersistentLayout(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 })
  await mount(page, 'persistent')
  const root = page.getByTestId('persistent-root')
  const frame = root.locator('[data-layout="canvas"]')
  const content = frame.locator('[data-workspace-content]')
  const main = root.locator('[data-workspace-main]')
  const assets = root.getByRole('region', { name: '常驻素材' })
  const inspector = root.getByRole('region', { name: '常驻检查器' })
  const assetPanel = assets.locator('..')
  const inspectorPanel = inspector.locator('..')
  await expect(main).toHaveCount(1)
  await expect(assets).toHaveCount(1)
  await expect(inspector).toHaveCount(1)
  await expect(root.getByRole('button', { name: '常驻素材' })).toHaveCount(0)
  await expect(root.getByRole('button', { name: '常驻检查器' })).toHaveCount(0)
  await expect(assetPanel).toHaveAttribute('data-collapsible', 'false')
  await expect(assetPanel).toHaveAttribute('data-presentation', 'inline')
  await expect(assetPanel).toHaveAttribute('data-narrow-placement', 'before')
  await expect(inspectorPanel).toHaveAttribute('data-collapsible', 'false')
  await expect(inspectorPanel).toHaveAttribute('data-presentation', 'inline')
  await expect(inspectorPanel).toHaveAttribute('data-overlay', 'false')
  await expect(inspectorPanel).toHaveAttribute('data-narrow-placement', 'after')
  for (const locator of [content, main, assets, inspector]) {
    expect(await locator.evaluate((el) => getComputedStyle(el).overflowY)).toBe('visible')
  }
  await expectVertical([assetPanel, main, inspectorPanel])
  const draft = page.getByLabel('运行描述')
  const assetInput = page.getByLabel('模板名称')
  const file = page.getByLabel('本地文件')
  const video = page.getByLabel('预览片段')
  const note = page.getByLabel('检查器备注')
  return { root, main, assets, inspector, assetPanel, inspectorPanel, draft, assetInput, file, video, note }
}

type PersistentLayout = Awaited<ReturnType<typeof openPersistentLayout>>

async function seedPersistentControls(ui: PersistentLayout) {
  await ui.draft.fill('保留选区内容')
  await ui.assetInput.fill('未保存的模板')
  await ui.note.fill('保留检查备注')
  await ui.file.setInputFiles({
    name: 'layout-sample.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('layout-foundation'),
  })
  await ui.video.evaluate((el: HTMLVideoElement) => {
    el.currentTime = 4.25
  })
  await ui.draft.focus()
  await ui.draft.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(1, 4))
  const handles = await Promise.all(
    [ui.draft, ui.assetInput, ui.file, ui.video, ui.note].map(async (locator) => {
      const handle = await locator.elementHandle()
      if (!handle) throw new Error('常驻控件未挂载')
      return handle
    }),
  )
  return handles
}

type PersistentHandles = Awaited<ReturnType<typeof seedPersistentControls>>

async function expectPersistentPreserved(ui: PersistentLayout, handles: PersistentHandles) {
  expect(await Promise.all(handles.map((handle) => handle.evaluate((el) => el.isConnected)))).toEqual([
    true,
    true,
    true,
    true,
    true,
  ])
  await expect(ui.draft).toBeFocused()
  await expect(ui.draft).toHaveValue('保留选区内容')
  expect(await ui.draft.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    1, 4,
  ])
  await expect(ui.assetInput).toHaveValue('未保存的模板')
  await expect(ui.note).toHaveValue('保留检查备注')
  await expect(ui.file).toHaveValue(/layout-sample\.txt$/u)
  await expect(ui.video).toHaveJSProperty('currentTime', 4.25)
}

test('常驻侧栏与 inline 检查器共享页面滚动，明确窄屏顺序且切换不丢实例', async ({ page }) => {
  const ui = await openPersistentLayout(page)
  const handles = await seedPersistentControls(ui)
  const { root, main, assets, assetPanel, inspectorPanel, draft, assetInput, note } = ui
  await assetInput.focus()
  await page.keyboard.press('Escape')
  await expect(assets).toBeVisible()
  await expect(assetInput).toBeVisible()
  await draft.focus()
  await page.getByRole('button', { name: '切换素材位置' }).evaluate((el: HTMLButtonElement) => el.click())
  await expect(assetPanel).toHaveAttribute('data-narrow-placement', 'after')
  await expectVertical([main, assetPanel, inspectorPanel])
  await expectPersistentPreserved(ui, handles)
  await page.keyboard.press('Tab')
  await expect(assetInput).toBeFocused()
  await draft.focus()
  await page.getByRole('button', { name: '切换变体' }).evaluate((el: HTMLButtonElement) => el.click())
  await expect(root.locator('[data-layout="editor"]')).toHaveCount(1)
  await expectPersistentPreserved(ui, handles)
  await page.setViewportSize({ width: 820, height: 900 })
  await expectVertical([main, assetPanel, inspectorPanel])
  await expectPersistentPreserved(ui, handles)
  await page.keyboard.press('Tab')
  await expect(assetInput).toBeFocused()
  await draft.focus()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expectHorizontal([assetPanel, main, inspectorPanel])
  await expectPersistentPreserved(ui, handles)
  await page.keyboard.press('Tab')
  await expect(note).toBeFocused()
  await draft.focus()
  await expect(page.getByLabel('模板名称')).toHaveCount(1)
  await expect(page.getByLabel('本地文件')).toHaveCount(1)
  await expect(page.getByLabel('预览片段')).toHaveCount(1)
  await expect(page.getByLabel('检查器备注')).toHaveCount(1)
  await capture(page, 'persistent')
  await expectPersistentPreserved(ui, handles)
})

test('无 container 的嵌入布局按视口折叠，隐藏不读取，展开回焦后保留实例', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 })
  await mount(page, 'embedded-activity')
  const frame = page.locator('[data-mode="embedded"][data-layout="canvas"]')
  await expect(frame).toHaveAttribute('data-container', 'none')
  expect(await frame.evaluate((el) => getComputedStyle(el).containerType)).toBe('normal')
  const toggle = page.getByRole('button', { name: '嵌入素材' })
  const stats = page.getByTestId('embedded-activity')
  const input = page.getByLabel('素材名称')
  await expect(toggle).toBeVisible()
  await expect(input).toHaveCount(0)
  await expect(stats).toHaveText('0 / 0')

  await page.setViewportSize({ width: 820, height: 900 })
  await expect(toggle).toBeVisible()
  await expect(stats).toHaveText('0 / 0')
  await page.setViewportSize({ width: 390, height: 900 })
  await toggle.tap()
  await expect(input).toBeVisible()
  await expect(stats).toHaveText('1 / 1')
  await input.fill('雨后')
  await input.press('Escape')
  await expect(toggle).toBeFocused()
  await expect(input).toBeHidden()
  await expect(stats).toHaveText('1 / 0')

  await toggle.press('Enter')
  await expect(input).toHaveValue('雨后')
  await expect(stats).toHaveText('1 / 1')
  await toggle.press('Enter')
  await expect(stats).toHaveText('1 / 0')
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(toggle).toBeHidden()
  await expect(input).toBeVisible()
  await expect(stats).toHaveText('1 / 1')
  await page.setViewportSize({ width: 390, height: 900 })
  await expect(input).toBeHidden()
  await expect(stats).toHaveText('1 / 0')
})
