import { startAnimationWebServices, type AnimationWebServices } from './support/animation-web-services.mts'
import { openAnimation, createSnapshotOne } from './support/cy-003-animation-flow.mts'
import { expect, test, type Page, type Locator } from '@playwright/test'
import { studioPdf } from '../../api/test/support/book-studio-fixture.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  openStudio,
  startStudioWebServices,
  type StudioWebServices,
} from './support/cy-011-book-studio-flow.mts'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'
import { startEditorWebServices, type EditorWebServices } from './support/editor-web-services.mts'
import { openEditor, initializeRevisionZero, waitReadyPreview } from './support/cy-001-editor-flow.mts'

test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })

type Services = AnimationWebServices | StudioWebServices | EditorWebServices

async function withProject<T extends Services>(page: Page, service: T, check: (s: T) => Promise<void>) {
  const blocked: string[] = []
  try {
    const origins =
      'allowedOrigins' in service ? service.allowedOrigins : [new URL(service.platform.url).origin]
    if ('simulator' in service) origins.push(new URL(service.simulator.url).origin)
    await blockExternal(page, new URL(service.webBase).origin, blocked, origins)
    await check(service)
    expect(blocked).toEqual([])
  } finally {
    await service.close()
  }
}

const viewports = [
  { width: 1440, height: 960, reducedMotion: 'no-preference' },
  { width: 820, height: 960, reducedMotion: 'no-preference' },
  { width: 390, height: 844, reducedMotion: 'reduce' },
] as const

async function views(page: Page, name: string, anchor: Locator) {
  const theme = page.locator('html')
  for (const { width, height, reducedMotion } of viewports) {
    await page.setViewportSize({ width, height })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion })
      await expect(theme).toHaveAttribute('data-theme', colorScheme)
      await anchor.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
      await expect.soft(anchor).toBeInViewport()
      const path = test.info().outputPath([name, width, colorScheme].join('-') + '.png')
      await page.screenshot({ path, animations: 'disabled' })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
}

const editorTargets = {
  books: {
    tools: '文案与配音',
    main: '选镜与出片',
    input: 'book-studio-script-input',
    scene: 'book-studio-layout-panel',
  },
  animation: {
    tools: '动画编辑工具',
    main: '动画舞台',
    input: 'animation-frames',
    scene: 'animation-snapshot-detail',
  },
}

async function editorRegions(page: Page, kind: keyof typeof editorTargets) {
  const book = kind === 'books'
  const target = editorTargets[kind]
  const tools = page.getByRole('region', { name: target.tools, exact: true })
  const main = page.getByRole('region', { name: target.main, exact: true })
  const input = page.getByTestId(target.input)
  const scene = page.getByTestId(target.scene)
  await expect(tools).toBeVisible()
  await expect(main).toBeVisible()
  await expect(tools.getByTestId(target.input)).toHaveCount(1)
  await expect(main.getByTestId(target.scene)).toHaveCount(1)
  const field = await input.elementHandle()
  const panel = await scene.elementHandle()
  const value = await input.inputValue()
  const fetches: string[] = []
  const watch = (request: import('@playwright/test').Request) => {
    const path = new URL(request.url()).pathname
    if (path.includes('/api/')) fetches.push(path)
  }
  page.on('request', watch)
  try {
    for (const { width, height } of viewports) {
      await page.setViewportSize({ width, height })
      const t = await tools.boundingBox()
      const m = await main.boundingBox()
      if (!t || !m) throw new Error('缺少工具或场景')
      const [first, second] = book ? [t, m] : [m, t]
      if (width === 1440) expect(first.x + first.width).toBeLessThanOrEqual(second.x + 1)
      else expect(first.y + first.height).toBeLessThanOrEqual(second.y + 1)
    }
    await views(page, kind + '-layout', book ? tools : main)
    await expect(input).toHaveValue(value)
    expect(await input.evaluate((el, original) => el === original, field)).toBe(true)
    expect(await scene.evaluate((el, original) => el === original, panel)).toBe(true)
    expect(fetches).toEqual([])
  } finally {
    page.off('request', watch)
    await field.dispose()
    await panel.dispose()
  }
}

function writes(page: Page) {
  const paths: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'POST' && path.includes('/api/') && !path.endsWith('/read-grants')) paths.push(path)
  })
  return paths
}

function titledPdf(title: string) {
  // The synthetic Info object is last, so only the cross-reference table moves.
  const hex = Buffer.from(title, 'utf16le').swap16().toString('hex')
  const pdf = studioPdf()
    .toString('latin1')
    .replace(/\/Title <FEFF[0-9A-F]+>/u, '/Title <FEFF' + hex + '>')
  return Buffer.from(pdf.replace(/startxref\n\d+/u, 'startxref\n' + pdf.indexOf('xref\n')), 'latin1')
}

async function queueBreakpoint(page: Page) {
  const queue = page.getByTestId('creation-batch')
  for (const width of [939, 940, 941]) {
    let viewport = 1100
    for (let step = 0; step < 6; step++) {
      await page.setViewportSize({ width: viewport, height: 960 })
      const actual = await queue.evaluate((el) => {
        let parent = el.parentElement
        while (parent && getComputedStyle(parent).containerType === 'normal') parent = parent.parentElement
        if (!parent) throw new Error('缺少图书容器')
        const css = getComputedStyle(parent)
        return parent.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
      })
      if (Math.abs(actual - width) < 0.5) break
      viewport += Math.round(width - actual)
    }
    const placement = await queue.evaluate((el) => getComputedStyle(el).gridColumnStart)
    console.log('批量队列容器目标宽', width, viewport, placement)
    expect.soft(placement).toBe(width < 940 ? 'auto' : '2')
    await expect(queue.getByTestId('creation-batch-item')).toHaveCount(2)
  }
}

async function checkBookWarnings(page: Page, title: string) {
  await page.route('**/books/*/creation', async (route) => {
    const response = await route.fetch()
    const payload: unknown = await response.json()
    if (
      !payload ||
      typeof payload !== 'object' ||
      !('creation' in payload) ||
      !payload.creation ||
      typeof payload.creation !== 'object'
    )
      throw new Error('缺少创作目录')
    const unavailableSources = [{ exportId: 'legacy-001', draftId: 'old', title, reason: '缺少可用分镜' }]
    await route.fulfill({
      response,
      json: { ...payload, creation: { ...payload.creation, unavailableSources } },
    })
  })
  await page.reload()
  await page.getByTestId('creation-mode-follow').press('Enter')
  const unavailable = page.getByTestId('creation-unavailable-sources')
  await expect(unavailable).toContainText('缺少可用分镜')
  await views(page, 'legacy', unavailable)
  const file = { name: title + '.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(101, 7) }
  await page.getByTestId('creation-pair-audios').setInputFiles([file, file])
  const rejected = page.getByTestId('creation-pair-rejected')
  await expect(rejected).toContainText(file.name)
  await views(page, 'rejected', rejected)
}

test('CY-015 长书名与批量移除、清空后键盘留在队列', async ({ page }) => {
  await withProject(page, await startStudioWebServices(), async (s) => {
    await openStudio(page, s)
    const by = (name: string) => page.getByTestId(name)
    const book = '第七章·试读' + 'Typography2026'.repeat(5)
    await by('book-studio-pdf-input').setInputFiles({
      name: book + '.pdf',
      mimeType: 'application/pdf',
      buffer: titledPdf(book),
    })
    await expect(by('book-studio-book-title')).toHaveText(book)
    await views(page, 'long', by('book-studio-book'))
    await prepareDraft(page)
    await editorRegions(page, 'books')
    await by('creation-mode-pick').click()
    await by('creation-style-STY-02').locator('input').check()
    await page.getByRole('link', { name: '批量队列', exact: true }).press('Enter')
    const add = by('creation-batch-add')
    const remove = by('creation-batch-remove')
    const changes = writes(page)
    await add.press('Enter')
    await add.press('Enter')
    await expect(remove).toHaveCount(2)
    await queueBreakpoint(page)
    await views(page, 'queue', by('creation-batch'))
    await remove.first().press('Enter')
    await expect(remove).toHaveCount(1)
    await expect.soft(remove).toBeFocused({ timeout: 750 })
    await remove.press('Enter')
    await expect.soft(add).toBeFocused({ timeout: 750 })
    await add.press('Enter')
    await by('creation-batch-clear').press('Enter')
    await expect(remove).toHaveCount(0)
    await expect.soft(add).toBeFocused({ timeout: 750 })
    await views(page, 'cleared', by('creation-batch'))
    expect(changes).toEqual([])
    await checkBookWarnings(page, book)
  })
})

test('CY-001 逐帧定位后进入交付并返回不导出、不重置播放头', async ({ page }) => {
  await withProject(page, await startEditorWebServices(), async (s) => {
    await openEditor(page, s)
    await initializeRevisionZero(page)
    await waitReadyPreview(page)
    const slider = page.getByRole('slider', { name: '工程播放头' })
    await slider.press('End')
    await slider.press('ArrowLeft')
    await expect(slider).toHaveValue('58')
    const changes = writes(page)
    const nav = page.getByRole('navigation', { name: '工程交付' })
    for (const [name, kind] of [
      ['工程交接', 'handoff'],
      ['成片与工程导出', 'export'],
    ] as const) {
      await nav.getByRole('link', { name, exact: true }).press('Enter')
      const panel = page.getByTestId('editor-' + kind + '-panel')
      await expect(panel).toBeFocused()
      await views(page, kind, panel)
      await panel.getByRole('link', { name: '返回剪辑台' }).press('Enter')
      await expect(nav).toBeFocused()
      await expect(slider).toHaveValue('58')
      await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')
    }
    expect(changes).toEqual([])
  })
})
test('CY-003 快照附近打开音效并返回，保留编辑值与画面', async ({ page }) => {
  await withProject(page, await startAnimationWebServices(), async (s) => {
    await openAnimation(page, s)
    const { digest } = await createSnapshotOne(page, s)
    const stage = page.getByTestId('animation-snapshot-detail')
    const frames = page.getByTestId('animation-frames')
    await frames.fill('4')
    await expect(stage.getByRole('img')).toBeVisible()
    await editorRegions(page, 'animation')
    const changes = writes(page)
    const sound = page.getByTestId('cy-sound')
    const summary = sound.locator('summary').first()
    const recipe = page.getByTestId('animation-recipe-panel')
    await expect.soft(recipe.locator('dl')).toHaveCount(0, { timeout: 500 })
    await recipe.locator('summary').press('Enter')
    await expect(recipe.locator('dl')).toBeVisible()
    await recipe.locator('summary').press('Enter')
    await expect.soft(recipe.locator('dl')).toHaveCount(0, { timeout: 500 })

    await summary.press('Enter')
    await expect(sound.getByRole('link', { name: '进入本项目混音' })).toBeVisible()
    await views(page, 'sound', sound)
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    await expect.soft(summary).toBeFocused({ timeout: 750 })
    await expect.soft(sound).not.toHaveAttribute('open', '', { timeout: 750 })
    await views(page, 'stage', stage)
    const shortcut = stage.getByRole('button', { name: '随包声音' })
    await expect(shortcut).toBeInViewport({ ratio: 1 })
    await shortcut.press('Enter')
    await expect(summary).toBeFocused()
    await expect(summary).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Escape')
    await expect(shortcut).toBeFocused()
    await expect(sound).not.toHaveAttribute('open', '')
    await expect.soft(page.getByTestId('animation-snapshot-timeline')).toBeInViewport({ timeout: 750 })
    await views(page, 'return', stage)
    await expect(frames).toHaveValue('4')
    await expect(stage).toHaveAttribute('data-snapshot-digest', digest)
    await expect(page.getByTestId('animation-snapshot-timeline')).toContainText('2 帧')
    await expect(page.getByTestId('animation-snapshot-item')).toHaveCount(1)
    expect(changes).toEqual([])
  })
})
