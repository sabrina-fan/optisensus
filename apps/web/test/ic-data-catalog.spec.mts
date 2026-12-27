import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { bundleFixture, bundleItem } from '../../api/test/support/bundle-fixtures.mts'
import { harnessAdminSession } from '../../api/test/support/platform-admin-http.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'

function directory(key: string, title: string, entries: unknown[]) {
  return {
    ...bundleItem(key),
    kind: 'ic-directory',
    title: 'Popost · ' + title,
    payload: { documents: { [title]: entries } },
  }
}

function sample() {
  const templates = Array.from({ length: 199 }, (_, i) => ({
    id: 'guide-' + i,
    platform: '图文',
    name: i === 198 ? '山野手记 199 · 海岸线' : '山野手记 ' + (i + 1),
    summary: '用远景和近景对照季节变化。',
    categories: ['旅行', i === 0 ? '自然' : '摄影'],
    useWhen: i === 198 ? '适合沿海骑行路线。' : '适合记录同一地点的四季。',
    output: '三页图文',
    instructions: '隐藏的指令',
    url: 'https://example.invalid',
  }))
  const videos = Array.from({ length: 462 }, (_, i) => ({
    name: '片头 ' + (i + 1),
    seconds: 3.5,
    class: '转场',
    tags: ['光影', i === 461 ? 'Sunrise' : '淡入'],
    about: i === 461 ? '清晨的光线渐渐照亮文字。' : '文字从画面中央淡入。',
  }))
  return [
    directory('community', '社区模板', templates),
    directory('videos', '视频示例', videos),
    directory('fonts', '字体角色', [{ label: '合成字体' }]),
    {
      ...bundleItem('lesson'),
      kind: 'ic-lesson',
      title: '阅读材料',
      payload: { documents: { 社区模板: '仅作为教程阅读' } },
    },
  ]
}

async function catalogAccounts(h: Harness) {
  const { group } = await h.scenario('catalog')
  const admin = await harnessAdminSession({
    base: h.base,
    space: h.space,
    request: h.context().client.request,
  })
  return { operator: admin.cookie, employee: group.account.cookie }
}

async function publish(page: Page, origin: string, cookie: string, release: string) {
  await login(page, origin, cookie)
  await page.goto(origin + '/admin/bundles')
  await page.getByLabel('批次摘要', { exact: true }).fill(release)
  await page.getByRole('button', { name: '预检', exact: true }).click()
  await expect(page.getByText('预检结果', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '发布', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '确认发布此批次？' })
  await expect(dialog).toContainText(release)
  await dialog.getByRole('button', { name: '确认发布', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('已发布')
}

async function openCatalog(page: Page, origin: string, cookie: string) {
  await login(page, origin, cookie)
  await page.goto(origin + '/ic-001/canvas')
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await page.getByText('随包创作资料', { exact: true }).click()
  await page.getByRole('button', { name: 'Popost · 社区模板' }).click()
  await expect(page.getByRole('searchbox', { name: '搜索社区模板' })).toBeVisible()
}

async function templates(page: Page, info: TestInfo) {
  const shelf = page.locator('#ic-data')
  const search = shelf.getByRole('searchbox', { name: '搜索社区模板' })
  await expect(shelf.getByRole('listitem')).toHaveCount(12)
  await expect(shelf.getByRole('status')).toContainText('199')
  await expect(shelf.locator('pre, a')).toHaveCount(0)
  await expect(shelf).not.toContainText('隐藏的指令')
  await expect(shelf).not.toContainText('example.invalid')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await shelf.screenshot({ path: info.outputPath('catalog-pages.png') })
  await search.fill('自然')
  await expect(shelf.getByRole('listitem')).toHaveCount(1)
  await search.fill('隐藏的指令')
  await expect(shelf.getByRole('listitem')).toHaveCount(0)
  await search.fill('')
  await shelf.getByRole('listitem').last().scrollIntoViewIfNeeded()
  await search.focus()
  await search.press('Tab')
  await expect(shelf.getByRole('button', { name: '下一页' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(shelf.getByRole('listitem').first()).toContainText('山野手记 13')
  await expect(shelf.getByRole('listitem').first()).toBeInViewport()
  await shelf.getByRole('button', { name: '上一页' }).click()
  await expect(shelf.getByRole('listitem').first()).toContainText('自然')
  await search.fill('无结果')
  await expect(shelf.getByText('没有匹配的条目')).toBeVisible()
  await search.fill('骑行')
  const match = shelf.getByRole('listitem')
  await expect(match).toHaveCount(1)
  for (const label of ['山野手记 199', '摄影', '三页图文', '远景', 'guide-198'])
    await expect(match).toContainText(label)
  await shelf.screenshot({ path: info.outputPath('catalog-light.png') })
}

async function videos(page: Page, info: TestInfo) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const shelf = page.locator('#ic-data')
  await shelf.getByRole('button', { name: 'Popost · 视频示例' }).click()
  const search = shelf.getByRole('searchbox', { name: '搜索视频示例' })
  await expect(search).toHaveValue('')
  await expect(shelf.getByRole('listitem')).toHaveCount(12)
  await expect(shelf.getByRole('status')).toContainText('462')
  await search.fill(' sunrise ')
  const match = shelf.getByRole('listitem')
  await expect(match).toHaveCount(1)
  for (const label of ['片头 462', '3.5 秒', '转场', '清晨']) await expect(match).toContainText(label)
  expect(
    await shelf.evaluate(
      (el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth,
    ),
  ).toBe(true)
  await shelf.screenshot({ path: info.outputPath('catalog-dark.png') })
  await shelf.getByRole('button', { name: 'Popost · 字体角色' }).click()
  await expect(shelf.locator('pre')).toContainText('合成字体')
  await shelf.getByRole('button', { name: '阅读材料' }).click()
  await expect(shelf.locator('pre')).toHaveText('仅作为教程阅读')
  await expect(shelf.getByRole('searchbox')).toHaveCount(0)
}

test('IC-DATA 员工检索旧目录和新版只读模板、视频示例', async ({ page }, info) => {
  const files = bundleFixture()
  try {
    const old = files.release([directory('community', '社区模板', [{ name: '旧版旅程' }, { name: '清晨' }])])
    const current = files.release(sample(), 2)
    await withAssistant(
      page,
      async (h, origin) => {
        const { operator, employee } = await catalogAccounts(h)
        await page.emulateMedia({ colorScheme: 'light' })
        await publish(page, origin, operator, old)
        await openCatalog(page, origin, employee)
        await page.getByRole('searchbox', { name: '搜索社区模板' }).fill('旅程')
        await expect(page.locator('#ic-data').getByRole('listitem')).toHaveText(['旧版旅程'])
        await publish(page, origin, operator, current)
        await openCatalog(page, origin, employee)
        await templates(page, info)
        await videos(page, info)
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})
