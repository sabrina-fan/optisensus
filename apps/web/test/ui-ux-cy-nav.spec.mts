import { expect, test, type Page, type Locator } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditorWebServices } from './support/editor-web-services.mts'
import { openEditor, initializeRevisionZero, waitReadyPreview } from './support/cy-001-editor-flow.mts'

const routes = [
  'editor',
  'animation',
  'books',
  'library',
  'frame-jobs',
  'history',
  'script-pairing',
  'manuscript',
  'reference-proposals',
  'edit-approvals',
]
const labels = [
  '工程剪辑',
  '代码动画',
  '图书剪辑',
  '素材库',
  '取帧批注',
  '历史成片',
  '原片配稿',
  '原稿校对',
  '参考片研究',
  '截图与样片审批',
  '版本改片',
]
const capture = (page: Page, name: string) =>
  page.screenshot({
    path: '../../.cache/ux-cy-nav/' + (process.env.CY_NAV_CAPTURE ?? 'run') + '/' + name + '.png',
    animations: 'disabled',
  })
const menu = (page: Page) => page.getByRole('navigation', { name: '项目导航' })
const trigger = (page: Page) => page.getByRole('button', { name: /项目导航/u })

async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 26; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((e) => e === document.activeElement)) return
  }
  await expect(target).toBeFocused({ timeout: 300 })
}

async function verifyRing(link: Locator, route: string) {
  const metrics = await link.evaluate(async (el) => {
    await new Promise<void>((done) => requestAnimationFrame(() => done()))
    const rect = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
    let left = 0,
      right = innerWidth,
      top = 0,
      bottom = innerHeight
    for (let p = el.parentElement; p; p = p.parentElement) {
      const box = p.getBoundingClientRect()
      const css = getComputedStyle(p)
      if (css.overflowX !== 'visible') {
        left = Math.max(left, box.left + p.clientLeft)
        right = Math.min(right, box.left + p.clientLeft + p.clientWidth)
      }
      if (css.overflowY !== 'visible') {
        top = Math.max(top, box.top + p.clientTop)
        bottom = Math.min(bottom, box.top + p.clientTop + p.clientHeight)
      }
    }
    const clearance = Math.min(rect.left - left, right - rect.right, rect.top - top, bottom - rect.bottom)
    return {
      label: el.textContent,
      ring,
      clearance,
      front: el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
    }
  })
  console.log(route, JSON.stringify(metrics))
  expect.soft(metrics.front, route).toBe(true)
  expect.soft(metrics.ring).toBeGreaterThan(0)
  expect.soft(metrics.clearance, route + ' ' + metrics.label).toBeGreaterThanOrEqual(metrics.ring)
}

async function openNavigation(page: Page, route: string) {
  const popup = routes.indexOf(route) < 3
  if (popup) {
    const back = page.getByTestId('back-to-workbench')
    const history = page.getByRole('link', { name: '历史成片', exact: true })
    const left = await back.boundingBox()
    const right = await history.boundingBox()
    if (!left || !right) throw new Error('缺少工作台或历史成片入口')
    expect.soft(Math.abs(left.y - right.y)).toBeLessThan(10)
    expect.soft(right.x).toBeGreaterThan(left.x + left.width)
    await capture(page, route + '-entry')
  }
  const hasMenu = popup || route === 'reference-proposals' || route === 'edit-approvals'
  if (hasMenu) {
    await tabTo(page, trigger(page))
    await page.keyboard.press('Enter')
  }
  if (!popup && route !== 'frame-jobs')
    await expect.soft(page.locator('main .head .eyebrow')).toBeHidden({ timeout: 300 })
  return hasMenu
}

async function tabAcross(page: Page, links: Locator, route: string) {
  await tabTo(page, links.first())
  for (const i of labels.keys()) {
    if (i) await page.keyboard.press('Tab')
    await expect(links.nth(i)).toBeFocused()
    await verifyRing(links.nth(i), route)
    if (route === 'frame-jobs' && [6, 9].includes(i)) await capture(page, route + i)
  }
  for (let i = labels.length - 2; i >= 0; i--) {
    await page.keyboard.press('Shift+Tab')
    await expect(links.nth(i)).toBeFocused()
    await verifyRing(links.nth(i), route + ' reverse')
  }
}

async function walk(page: Page, route: string) {
  const popup = await openNavigation(page, route)
  const nav = menu(page)
  const links = nav.getByRole('link')
  await expect(links).toHaveText(labels)
  const current = nav.locator('[aria-current=page]')
  const label = labels[routes.indexOf(route)]
  if (!label) throw new Error('未知项目入口 ' + route)
  await expect(current).toHaveText(label)
  await expect.soft(current).toBeInViewport({ ratio: 0.99, timeout: 500 })
  await capture(page, route)
  await tabAcross(page, links, route)
  if (popup) {
    await page.keyboard.press('Escape')
    await expect(trigger(page)).toBeFocused()
    await expect(nav).toBeHidden()
  }
}

test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
test('CY 项目入口真实 Tab 与逆向回焦、取帧及保存重开', async ({ page }) => {
  const s = await startEditorWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(
      page,
      s.webBase,
      blocked,
      [s.platform.url, s.simulator.url].map((u) => new URL(u).origin),
    )
    await openEditor(page, s)
    const editor = page.url()
    await initializeRevisionZero(page)
    await waitReadyPreview(page)
    await page.goto(editor.replace('/editor?', '/frame-jobs?'))
    await tabTo(page, page.getByTestId('frame-studio-mode-toggle'))
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('frame-history-mode-toggle')).toBeVisible()
    await walk(page, 'frame-jobs')
    for (const route of routes.filter((r) => r !== 'frame-jobs')) {
      if (!(await menu(page).isVisible())) await trigger(page).tap()
      await menu(page).getByRole('link').nth(routes.indexOf(route)).tap()
      await expect(page).toHaveURL(editor.replace('/editor?', '/' + route + '?'))
      await walk(page, route)
    }
    await trigger(page).tap()
    await menu(page).getByRole('link', { name: '版本改片' }).tap()
    await expect(page).toHaveURL(editor.replace('/editor?', '/revisions?'))
    await page.getByTestId('back-to-approvals').tap()
    await expect(page).toHaveURL(editor.replace('/editor?', '/edit-approvals?'))
    await trigger(page).tap()
    await touchReopen(page, editor)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function touchReopen(page: Page, editor: string) {
  await menu(page).getByRole('link', { name: '工程剪辑' }).tap()
  await expect(page).toHaveURL(editor)
  await waitReadyPreview(page)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  const draft = page.getByTestId('editor-draft-subtitle-text').first()
  await expect
    .poll(() =>
      page.getByTestId('editor-preview-video').evaluate((el) => (el as HTMLVideoElement).readyState),
    )
    .toBeGreaterThanOrEqual(2)
  await draft.fill('重排不丢改稿')
  const original = await draft.elementHandle()
  const calls: string[] = []
  page.on('request', (request) => {
    if (['fetch', 'xhr'].includes(request.resourceType()))
      calls.push(request.method() + ' ' + new URL(request.url()).pathname)
  })
  await resizeAndToggle(page)
  expect(calls).toEqual([])
  expect(await draft.evaluate((el, previous) => el === previous, original)).toBe(true)
  await expect(draft).toHaveValue('重排不丢改稿')
  await page.getByTestId('editor-save').tap()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1')
  await page.getByRole('link', { name: '历史成片', exact: true }).tap()
  await menu(page).getByRole('link', { name: '工程剪辑' }).tap()
  await expect(draft).toHaveValue('重排不丢改稿')
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1')
  await trigger(page).tap()
  await menu(page).getByRole('link', { name: '取帧批注' }).tap()
  await expect(page).toHaveURL(/frame-jobs.*studio=1/u)
}

async function resizeAndToggle(page: Page) {
  for (const [width, height] of [
    [390, 844],
    [820, 960],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      if (width === 390)
        expect.soft((await page.getByTestId('editor-preview-stage').boundingBox())?.y).toBeLessThan(205)
      await capture(page, 'editor-' + width + colorScheme)
      await trigger(page).tap()
      await expect(menu(page)).toBeVisible()
      await capture(page, 'popup-' + width + colorScheme)
      await page.keyboard.press('Escape')
      await expect(trigger(page)).toBeFocused()
    }
  }
}
