import { expect, test, type Page } from '@playwright/test'
import { create, owner } from './support/ic-005-services.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import {
  createSessionAccount,
  inviteMember,
  acceptInvitation,
  removeMember,
} from './support/permissions-web-api.mts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function press(page: Page, label: string) {
  await button(page, label).press('Enter')
  await expect(button(page, label)).toHaveAttribute('aria-expanded', 'true')
}

async function roundTrip(page: Page, requests: string[]) {
  await press(page, '创作工具')
  expect(requests.filter((path) => /personal-assets|prompts|deliveries|drafts/.test(path))).toEqual([])
  await press(page, '提示词库')
  const input = page.getByTestId('prompt-form-title')
  await input.fill('切换仍保留')
  expect(requests.filter((path) => /personal-assets|deliveries|drafts/.test(path))).toEqual([])
  const promptReads = () => requests.filter((path) => path.includes('/prompts'))
  const initial = promptReads()
  expect(initial.length).toBeGreaterThan(0)
  for (const name of ['我的素材', '交付归档', '离线草稿', '提示词库']) await press(page, name)
  await expect(input).toHaveValue('切换仍保留')
  expect(promptReads()).toEqual(initial)
  await page.keyboard.press('Escape')
  await expect(button(page, '创作工具')).toBeFocused()
  await press(page, '创作工具')
  await press(page, '提示词库')
  await expect(input).toHaveValue('切换仍保留')
  await input.scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('retained.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
}

test('创作来源逐个打开，键盘切换保留本稿输入，换稿、换人和撤权隔离', async ({ page }) => {
  const services = await startWebServices()
  try {
    const { webBase, apiBase } = services
    const user = await owner(apiBase, 'source-owner')
    const a = await create(user, '第一稿', false)
    await create(user, '第二稿', false)
    const writer = await createSessionAccount(apiBase, 'writer-source@example.test', '编辑者')
    await acceptInvitation(
      apiBase,
      writer.cookie,
      await inviteMember(apiBase, user.headers.Cookie, user.workspace, writer.email, 'member'),
    )
    const blocked: string[] = [],
      writes: string[] = [],
      reads: string[] = []
    await blockExternal(page, webBase, blocked)
    await login(page, webBase, writer.cookie)
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname
      if (req.method() === 'GET') reads.push(path)
      else if (['PUT', 'PATCH', 'POST', 'DELETE'].includes(req.method())) writes.push(path)
    })
    await page.goto(webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + a.id)
    await roundTrip(page, reads)
    await button(page, '画布库').click()
    await page.getByTestId('canvas-item').filter({ hasText: '第二稿' }).click()
    await expect(page.getByTestId('canvas-detail-name')).toHaveText('第二稿')
    await press(page, '创作工具')
    await press(page, '提示词库')
    const title = page.getByTestId('prompt-form-title')
    await expect(title).toHaveValue('')
    await title.fill('仅编辑者')
    await press(page, '我的素材')
    await login(page, webBase, user.headers.Cookie)
    await button(page, '提示词库').press('Enter')
    await expect(page.getByRole('alert').filter({ hasText: '刷新画布' })).toBeVisible()
    await expect(title).toHaveCount(0)
    await login(page, webBase, writer.cookie)
    await page.reload()
    await press(page, '创作工具')
    await press(page, '提示词库')
    await title.fill('撤权前')
    await press(page, '我的素材')
    await removeMember(apiBase, user.headers.Cookie, user.workspace, writer.userId)
    await button(page, '提示词库').press('Enter')
    await expect(page.getByRole('alert').filter({ hasText: '刷新画布' })).toBeVisible()
    await expect(title).toHaveCount(0)
    expect(writes).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('UI-004 侧栏返回后滚动到素材按钮，按下与松开仍命中同一控件', async ({ page }, info) => {
  const services = await startWebServices()
  try {
    const { webBase, apiBase } = services
    const user = await owner(apiBase, 'source-mouse')
    const canvas = await create(user, '视口定位', false)
    const blocked: string[] = []
    await blockExternal(page, webBase, blocked)
    await login(page, webBase, user.headers.Cookie)
    await page.goto(webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + canvas.id)
    for (const width of [1180, 390]) {
      await page.setViewportSize({ width, height: 760 })
      await page.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await button(page, '画布库').click()
      await expect(page.getByRole('region', { name: '画布库' })).toBeInViewport()
      await page.keyboard.press('Shift+Tab')
      await expect(button(page, '画布库')).toBeFocused()
      await button(page, '创作工具').click()
      const assets = button(page, '我的素材')
      await assets.evaluate((el) => el.scrollIntoView({ inline: 'start', block: 'nearest' }))
      await expect(page.getByTestId('board')).toBeInViewport({ ratio: 0.98 })
      await assets.click({ button: 'left' })
      await expect(page.getByTestId('personal-assets-panel')).toBeInViewport()
      const sync = page.getByTestId('personal-sync-button')
      await sync.scrollIntoViewIfNeeded()
      await expect(sync).toBeInViewport({ ratio: 1 })
      await expect(page.getByTestId('board')).toBeInViewport({ ratio: 0.98 })
      await page.screenshot({ path: info.outputPath('assets-' + width + '.png') })
      await page.keyboard.press('Escape')
      await expect(button(page, '创作工具')).toBeFocused()
    }
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
