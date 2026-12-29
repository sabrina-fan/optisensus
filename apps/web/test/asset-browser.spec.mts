import { expect, test, type Page } from '@playwright/test'
import { create, owner } from './support/ic-005-services.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import { selectIcCanvasTool } from './support/panel-navigation.mts'

async function openLibrary(page: Page, services: Awaited<ReturnType<typeof startWebServices>>) {
  const user = await owner(services.apiBase, 'asset-browser')
  const canvas = await create(user, '素材浏览', false)
  await blockExternal(page, services.webBase, services.blocked)
  await login(page, services.webBase, user.headers.Cookie)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(
    services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + canvas.id,
  )
  await selectIcCanvasTool(page, '我的素材')
}

async function checkDraft(page: Page) {
  const id = (name: string) => page.getByTestId('personal-' + name)
  const title = '清晨的港口' + 'MorningHarbour'.repeat(8)
  await id('create-toggle').press('Enter')
  await id('create-title').fill(title)
  await id('create-content').fill('远处的船')
  await id('create-submit').press('Enter')
  await expect(id('create-toggle')).toBeFocused()
  await id('asset-select').press('Space')
  await id('asset-edit').press('Enter')
  await id('edit-title').fill('未保存的标题')
  const traffic: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/personal-assets')) traffic.push(request.method())
  })
  const grid = page.getByRole('button', { name: '网格视图' })
  await expect(grid).toBeVisible()
  await grid.press('Enter')
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    const panel = id('assets-panel')
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await expect(id('edit-title')).toHaveValue('未保存的标题')
  }
  await page.getByRole('button', { name: '列表视图' }).press('Space')
  await expect(id('asset-select')).toBeChecked()
  await id('edit-cancel').press('Enter')
  await expect(id('asset-edit')).toBeFocused()
  await expect(id('asset-title')).toHaveText(title)
  expect(traffic).toEqual([])
}

test('IC-011 切换素材列表和网格不丢选中与编辑稿，不重复请求，取消回焦', async ({ page }) => {
  const services = await startWebServices()
  try {
    await openLibrary(page, services)
    await expect(page.getByTestId('personal-assets-empty')).toBeVisible()
    await checkDraft(page)
    expect(services.blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('IC-011 首次读取失败不误报空库，重试期间禁止重复刷新，成功后清除错误', async ({ page }) => {
  const services = await startWebServices()
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  let reads = 0
  try {
    await page.route(
      services.webBase + '/api/workbench/workspaces/*/workbenches/ic/personal-assets',
      async (route) => {
        reads++
        if (reads === 1) return route.fulfill({ status: 503, json: { message: '素材读取失败' } })
        await hold
        return route.fallback()
      },
    )
    await openLibrary(page, services)
    const panel = page.getByTestId('personal-assets-panel')
    await expect(panel.getByRole('alert')).toContainText('素材读取失败')
    await expect(page.getByTestId('personal-assets-empty')).toHaveCount(0)
    await panel.getByRole('button', { name: '重试加载' }).press('Enter')
    await expect(page.getByTestId('personal-assets-loading')).toBeVisible()
    await expect(page.getByTestId('personal-reload-button')).toBeDisabled()
    release()
    await expect(page.getByTestId('personal-assets-empty')).toBeVisible()
    await expect(panel.getByRole('alert')).toHaveCount(0)
    await expect(page.getByTestId('personal-search-input')).toBeFocused()
    expect(reads).toBe(2)
    expect(services.blocked).toEqual([])
  } finally {
    release()
    await services.close()
  }
})

test('IC-011 窄屏网格中同名素材可区分，查看标识后保留筛选、焦点与选择', async ({ page }) => {
  const services = await startWebServices()
  const id = (name: string) => page.getByTestId('personal-' + name)
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await openLibrary(page, services)
    for (const content of ['海边', '山顶']) {
      await id('create-toggle').click()
      await id('create-title').fill('日出')
      await id('create-content').fill(content)
      await id('create-submit').click()
      await expect(id('create-toggle')).toBeFocused()
    }
    await id('search-input').fill('日出')
    await page.getByRole('button', { name: '网格视图' }).press('Space')
    const rows = id('asset-item')
    await expect(rows).toHaveCount(2)
    const positions = await rows.evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().left),
    )
    expect(positions[1]).toBeGreaterThan(positions[0]!)
    const labels = await id('asset-select').evaluateAll((items) =>
      items.map((item) => item.getAttribute('aria-label')),
    )
    expect(new Set(labels).size).toBe(2)
    const row = rows.filter({ hasText: '海边' })
    const selected = row.getByRole('checkbox')
    await selected.press('Space')
    const details = row.locator('summary').first()
    await details.press('Enter')
    await expect(row.getByTestId('personal-asset-id')).toHaveText((await row.getAttribute('data-entry-id'))!)
    await details.press('Space')
    await expect(details).toBeFocused()
    await expect(selected).toBeChecked()
    await expect(id('search-input')).toHaveValue('日出')
    expect(services.blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('IC-011 保存后条目不再匹配筛选时回焦搜索，重复提交只写一次', async ({ page }) => {
  const services = await startWebServices()
  const id = (name: string) => page.getByTestId('personal-' + name)
  try {
    await openLibrary(page, services)
    await id('create-toggle').click()
    await id('create-title').fill('旧标题')
    await id('create-content').fill('草稿')
    await id('create-submit').press('Enter')
    await expect(id('create-toggle')).toBeFocused()
    await id('search-input').fill('旧标题')
    await id('asset-edit').press('Enter')
    await id('edit-title').fill('新标题')
    let writes = 0
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/personal-assets/entries/')) writes++
    })
    await id('edit-save').evaluate((element) => {
      if (element instanceof HTMLButtonElement) {
        element.focus()
        element.click()
        element.click()
      }
    })
    await expect(id('assets-empty')).toBeVisible()
    await expect(id('search-input')).toBeFocused()
    await id('search-input').fill('')
    await expect(id('asset-title')).toHaveText('新标题')
    expect(writes).toBe(1)
    expect(services.blocked).toEqual([])
  } finally {
    await services.close()
  }
})
