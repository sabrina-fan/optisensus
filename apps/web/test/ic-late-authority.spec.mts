import { expect, test, type Page } from '@playwright/test'
import { directorServices, create, owner } from './support/ic-005-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import {
  createSessionAccount,
  inviteMember,
  acceptInvitation,
  removeMember,
} from './support/permissions-web-api.mts'

let services: Awaited<ReturnType<typeof directorServices>>
test.beforeAll(async () => {
  services = await directorServices(true)
})
test.afterAll(async () => {
  await services?.close()
})
async function prepare(page: Page, tag: string) {
  const { apiBase, webBase, blocked, assets } = services
  const user = await owner(apiBase, tag)
  const board = await create(user, '回执测试', true)
  const editor = await createSessionAccount(apiBase, tag + '-editor@example.test', '合成编辑')
  await acceptInvitation(
    apiBase,
    editor.cookie,
    await inviteMember(apiBase, user.headers.Cookie, user.workspace, editor.email, 'member'),
  )
  await blockExternal(page, webBase, blocked, [new URL(assets.url).origin])
  await login(page, webBase, editor.cookie)
  await page.goto(webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + board.id)
  await expect(page.getByTestId('board')).toBeVisible()
  return {
    switchUser: () => login(page, webBase, user.headers.Cookie),
    revoke: () => removeMember(apiBase, user.headers.Cookie, user.workspace, editor.userId),
  }
}
for (const action of ['switchUser', 'revoke'] as const) {
  test('导演台写回已提交后身份变化，迟到的成功回执不保留私有舞台 ' + action, async ({ page }, info) => {
    const context = await prepare(page, 'late-' + action.toLowerCase())
    await page.getByRole('article', { name: 'left' }).press('Enter')
    const stage = page.getByTestId('director-stage')
    await expect(stage).toHaveAttribute('data-ready', 'true')
    const writes: number[] = []
    await page.route('**/document', async (route) => {
      const response = await route.fetch()
      writes.push(response.status())
      if (writes.length === 1) await context[action]()
      await route.fulfill({ response })
    })
    await page.getByRole('button', { name: '保存工程与机位' }).click()
    await expect.poll(() => writes.length).toBe(1)
    await expect.soft(stage).toHaveCount(0, { timeout: 9000 })
    const origin = page.getByRole('article', { name: 'left' })
    await expect(origin).toBeFocused()
    await origin.press('Enter')
    await expect(page.getByTestId('board-status')).toContainText('无权写入')
    await expect(stage).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('receipt.png') })
    await expect(page.getByTestId('canvas-director-left')).toBeDisabled()
    expect(writes).toEqual([200])
    expect(services.blocked).toEqual([])
  })
}
test('切换创作来源的核验回执晚于撤权，不能重新显示上次的私有输入', async ({ page }, info) => {
  const context = await prepare(page, 'late-source')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('创作工具').press('Enter')
  await button('提示词库').press('Enter')
  const input = page.getByTestId('prompt-form-title')
  await input.fill('旧账号未提交的输入')
  await button('交付归档').press('Enter')
  await expect(page.getByTestId('delivery-panel')).toBeVisible()
  await expect(page.getByTestId('delivery-panel')).toHaveCSS('display', 'block')
  await button('我的素材').press('Enter')
  await expect(input).toHaveCount(0)
  await page.route(
    '**/workbenches/ic/projects',
    async (route) => {
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      await context.revoke()
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await button('提示词库').press('Enter')
  await expect.soft(page.getByRole('alert').filter({ hasText: '刷新画布' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('source.png') })
  await expect(input).toHaveCount(0)
  expect(services.blocked).toEqual([])
})

test('正常保存不重置默认机位、节点选区或播放头，切宽后退出回到原节点', async ({ page }, info) => {
  await prepare(page, 'stage-position')
  const origin = page.getByRole('article', { name: 'left' })
  await origin.press('Enter')
  const stage = page.getByTestId('director-stage')
  await expect(stage).toHaveAttribute('data-ready', 'true')
  await expect(stage).toHaveAttribute('data-active-camera', 'cam_1')
  const head = page.getByRole('slider', { name: '分镜播放头' })
  await expect(head).toHaveValue('0')
  await head.press('ArrowRight')
  await expect(head).toHaveValue('1')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'PUT') writes.push(new URL(r.url()).pathname)
  })
  await page.getByRole('button', { name: '保存工程与机位' }).click()
  await expect(page.getByTestId('director-capture-status')).toContainText('已保存')
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(head).toHaveValue('1')
      await expect(stage).toHaveAttribute('data-active-camera', 'cam_1')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await page.screenshot({
        path: info.outputPath('stage-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
    }
  }
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await expect(origin).toBeFocused()
  await expect(origin).toHaveAttribute('data-selected', 'true')
  expect(writes).toHaveLength(1)
  expect(services.blocked).toEqual([])
})
