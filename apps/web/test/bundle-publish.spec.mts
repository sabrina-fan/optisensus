import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { bundleFixture, bundleItem, pixel } from '../../api/test/support/bundle-fixtures.mts'
import { harnessAdminSession } from '../../api/test/support/platform-admin-http.mts'
import { login, withAssistant } from './support/qa-ica-browser.mts'

test('DATA-001 管理员从工作台预检、发布和撤回，普通账号只能在授权工作台内读取', async ({ page }, info) => {
  const files = bundleFixture()
  const release = files.release([
    bundleItem('morning', [files.asset(pixel)]),
    bundleItem('portrait', [], 'personal'),
    { ...bundleItem('pending', [], 'hold'), reason: 'rights' },
  ])
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        const admin = await harnessAdminSession({
          base: h.base,
          space: h.space,
          request: h.context().client.request,
        })
        const { group } = await h.scenario('bundle')
        await login(page, origin, admin.cookie)
        const button = (name: string) => page.getByRole('button', { name, exact: true })
        await releaseFromAdmin(page, info, origin, release)
        const url = origin + '/api/workbench/workspaces/' + group.workspaceId + '/workbenches/ic/bundles'
        await login(page, origin, group.account.cookie)
        await page.goto(origin + '/workbench')
        await expect(page.getByRole('link', { name: '资料发布' })).toHaveCount(0)
        const workbench = origin + '/workbench/ic?workspaceId=' + group.workspaceId
        const shelf = await makePersonalCopy(page, info, workbench)
        const media = await checkMedia(page, url)
        await login(page, origin, admin.cookie)
        await page.goto(origin + '/admin/bundles')
        await button('查看详情').first().click()
        await button('撤回').click()
        await button('确认撤回').click()
        await expect(page.getByRole('status')).toHaveText('已撤回')
        await login(page, origin, group.account.cookie)
        expect((await page.request.get(media)).status()).toBe(404)
        await page.goto(workbench)
        await shelf.getByText('浏览资料', { exact: true }).click()
        await expect(shelf.getByRole('button', { name: '公开案例 morning' })).toHaveCount(0)
        await shelf.getByRole('button', { name: '我的独立副本' }).click()
        await expect(shelf.getByRole('img')).toHaveJSProperty('naturalWidth', 1)
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})

async function releaseFromAdmin(page: Page, info: TestInfo, origin: string, release: string) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto(origin + '/workbench')
  await page.getByRole('link', { name: '资料发布' }).click({ timeout: 5000 })
  await page.getByLabel('批次摘要', { exact: true }).fill(release)
  await button('预检').click()
  await expect(page.getByText('portrait', { exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('preflight.png'), fullPage: true })
  await button('发布').click()
  await button('确认发布').click()
  await expect(page.getByRole('status')).toContainText('已发布')
  await page.screenshot({ path: info.outputPath('published.png'), fullPage: true })
}
async function makePersonalCopy(page: Page, info: TestInfo, workbench: string) {
  await page.goto(workbench)
  const shelf = page.getByRole('region', { name: '随包资料' })
  await shelf.getByText('浏览资料', { exact: true }).click({ timeout: 5000 })
  await shelf.getByRole('button', { name: '公开案例 morning' }).click()
  await expect(shelf.getByText('保留原有镜头')).toBeVisible()
  await expect(shelf.getByRole('img')).toHaveJSProperty('naturalWidth', 1)
  await shelf.getByRole('button', { name: '复制到我的资料' }).click()
  await shelf.getByLabel('副本名称').fill('我的独立副本')
  await shelf.getByRole('button', { name: '保存名称' }).click()
  await expect(shelf.getByRole('button', { name: '我的独立副本' })).toBeVisible()
  await shelf.scrollIntoViewIfNeeded()
  await shelf.screenshot({ path: info.outputPath('copy.png') })
  return shelf
}
async function checkMedia(page: Page, url: string) {
  const listing = await page.request.get(url)
  expect(listing.status()).toBe(200)
  const items = ((await listing.json()) as { items: { id: string; key: string }[] }).items
  expect(items.map((i) => i.key)).toEqual(['morning', 'morning'])
  const media = url + '/' + items[0]!.id + '/media/cover'
  const cover = await page.request.get(media)
  expect(cover.status()).toBe(200)
  expect(await cover.body()).toEqual(pixel)
  expect(cover.headers()['cache-control']).toContain('no-store')
  const partial = await page.request.get(media, { headers: { Range: 'bytes=1-7' } })
  expect(partial.status()).toBe(206)
  expect(partial.headers()['content-range']).toBe('bytes 1-7/' + pixel.length)
  expect(await partial.body()).toEqual(pixel.subarray(1, 8))
  expect((await page.request.get(media + '?bad=1')).status()).toBe(400)
  expect((await page.request.get(media, { headers: { Range: 'bytes=0-2,4-6' } })).status()).toBe(416)
  return media
}

test('DATA-001 大目录超过普通响应上限仍可检索，普通成员分段浏览不暴露正文', async ({ page }, info) => {
  const files = bundleFixture()
  const cases = Array.from({ length: 1407 }, (_, i) => bundleItem('style-' + String(i + 1).padStart(4, '0')))
  const release = files.release(cases, 1, undefined, 'cy')
  try {
    await withAssistant(
      page,
      async (h, origin) => {
        const admin = await harnessAdminSession({
          base: h.base,
          space: h.space,
          request: h.context().client.request,
        })
        const { group } = await h.scenario('bundle-cy', 'cy')
        await login(page, origin, admin.cookie)
        await page.goto(origin + '/admin/bundles')
        await page.getByLabel('批次摘要', { exact: true }).fill(release)
        const button = (name: string) => page.getByRole('button', { name, exact: true })
        await button('预检').click()
        await expect(page.getByText('工作台共享 1407', { exact: true })).toBeVisible()
        await button('发布').click()
        await button('确认发布').click()
        await expect(page.getByRole('status')).toContainText('已发布')
        await login(page, origin, group.account.cookie)
        const index = page.waitForResponse((r) => r.url().endsWith('/workbenches/cy/bundles'))
        await page.goto(origin + '/workbench/cy?workspaceId=' + group.workspaceId)
        const list = await (await index).text()
        expect(Buffer.byteLength(list)).toBeGreaterThan(256 * 1024)
        expect(list).not.toContain('保留原有镜头')
        const shelf = page.getByRole('region', { name: '随包资料' })
        await shelf.getByText('浏览资料', { exact: true }).click()
        await expect(shelf.getByText('共 1407 项')).toBeVisible()
        await shelf.getByRole('button', { name: '下一页' }).click()
        await expect(shelf.getByRole('button', { name: '公开案例 style-0013' })).toBeVisible()
        await shelf.getByLabel('搜索资料').fill('1407')
        await shelf.getByRole('button', { name: '公开案例 style-1407' }).click()
        await expect(shelf.getByText('保留原有镜头')).toBeVisible()
        await shelf.screenshot({ path: info.outputPath('directory.png') })
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})

test('DATA-001 非平台管理员直达发布页时不显示后台或请求批次', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('bundle')
    await login(page, origin, group.account.cookie)
    const requests: string[] = []
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/admin/bundles/api')) requests.push(req.method())
    })
    const result = await page.goto(origin + '/admin/bundles')
    await expect(page).toHaveURL(origin + '/workbench')
    await expect(page.getByTestId('workbench-page')).toBeVisible()
    expect(await result?.text()).not.toContain('批次摘要')
    await expect(page.getByRole('heading', { name: '资料发布' })).toHaveCount(0)
    expect(requests).toHaveLength(0)
    await page.screenshot({ path: info.outputPath('member-home.png'), animations: 'disabled' })
  })
})
