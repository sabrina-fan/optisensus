import { createSessionAccount } from './support/permissions-web-api.mts'
import { assertPageHealthy } from './support/ui-001-layout-audit.mts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import { startModelWebServices } from './support/sh-004-models-web-services.mts'
import { startWorkflowWebServices } from './support/sh-005-workflow-web-services.mts'
import { fixture, selectMember } from './sh-workflow-budget-flow.mts'

test.use({ hasTouch: true })

async function layouts(page: Page, name: string) {
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        fullPage: true,
        path: test.info().outputPath(name + '-' + width + '-' + colorScheme + '.png'),
      })
      if (name === 'prices' && width === 1440) {
        const row = page.getByRole('row').filter({ hasText: 'estimate-1' })
        const tops = await row
          .getByRole('cell')
          .evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().top))
        expect(tops).toHaveLength(7)
        expect(new Set(tops).size).toBe(1)
      }
      await assertPageHealthy(page, name + width, colorScheme)
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
}

test('SH-ROLES 管理目录与估价窄屏可操作，编辑取消返回对应版本', async ({ page }) => {
  const s = await startModelWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    await login(page, s.webBase, s.adminCookie)
    await page.goto(s.webBase + '/admin/roles')
    await page.getByText('账号与平台管理员').click()
    await layouts(page, 'roles')
    await checkAdministrators(page, s.memberEmail)
    await page.getByRole('link', { name: /SH-004 模型空间/ }).click()
    await expect(page.getByTestId('opening-ic')).toBeVisible()
    await layouts(page, 'space')
    await page.getByRole('link', { name: /全部空间/ }).click()
    await page.getByRole('link', { name: '视频估价' }).click()
    await page.getByLabel('档案标识').fill('video-main')
    await page.getByRole('button', { name: '查询价格' }).click()
    await page.getByLabel('单价（元）').fill('0.18')
    const version = page.getByLabel('价格版本')
    await version.fill('estimate-1')
    await page.getByRole('button', { name: '发布估价' }).click()
    await expect(page.getByRole('table')).toContainText('estimate-1')
    await layouts(page, 'prices')
    const update = page.getByRole('button', { name: '更新', exact: true })
    expect.soft(await update.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(390)
    await update.press('Enter')
    await expect.soft(page.getByLabel('计价单位')).toBeFocused({ timeout: 1000 })
    await page.getByRole('button', { name: '取消' }).press('Enter')
    await expect.soft(update).toBeFocused({ timeout: 1000 })
    await page.getByRole('button', { name: '停用', exact: true }).press('Enter')
    await expect.soft(version).toBeFocused({ timeout: 1000 })
    await page.getByRole('button', { name: '取消' }).press('Enter')
    await update.press('Enter')
    await page.getByLabel('每份单位数').fill('2')
    await version.fill('estimate-1')
    await page.getByRole('button', { name: '发布估价' }).click()
    await expect(page.getByRole('main').getByRole('alert')).toContainText('冲突')
    await expect(version).toHaveValue('estimate-1')
    await expect(page.getByLabel('每份单位数')).toHaveValue('2')
    await page.screenshot({ fullPage: true, path: test.info().outputPath('conflict.png') })
    const retry = 'estimate-' + 'a'.repeat(80)
    await version.fill(retry)
    await page.getByRole('button', { name: '发布估价' }).tap()
    await expect(page.getByRole('table')).toContainText(retry)
    await expect(page.getByRole('row')).toHaveCount(4)
    await assertPageHealthy(page, '长版本名')
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('SH-ROLES 预算确认可键盘退回，保留输入且取消不开户', async ({ page }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    const f = await fixture(s, 'jm')
    const other = await createSessionAccount(s.apiBase, 'another@example.test', '合成作者')
    await f.assign(other.userId, 'member')
    await selectMember(page, f)
    const amount = page.getByLabel('费用上限（人民币元）')
    await expect(amount).toBeVisible()
    await layouts(page, 'budget')
    await checkIdentity(page, f.user.userId, other.userId)
    const posts = countWrites(page)
    await amount.fill('3.256800')
    const open = page.getByRole('button', { name: '开通费用账户' })
    await open.press('Enter')
    const cancel = page.getByRole('button', { name: '取消', exact: true })
    await expect.soft(cancel).toBeFocused({ timeout: 1000 })
    await cancel.press('Enter')
    await expect.soft(amount).toHaveValue('3.256800', { timeout: 1000 })
    await expect.soft(open).toBeFocused({ timeout: 1000 })
    await amount.fill('3.256800')
    await open.press('Enter')
    await cancel.press('Escape')
    await expect(open).toBeFocused()
    expect((await f.summary()).accounts).toHaveLength(0)
    expect(posts()).toBe(0)
    await open.press('Enter')
    await page.getByRole('button', { name: '确认开通' }).evaluate((button: HTMLButtonElement) => {
      button.click()
      button.click()
    })
    await expect(page.getByRole('status')).toContainText('已开通')
    expect(posts()).toBe(1)
    expect((await f.summary()).accounts).toMatchObject([{ userId: f.user.userId, limitAmount: 3256800 }])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

function countWrites(page: Page) {
  let posts = 0
  page.on('request', (req) => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/admin/roles') posts++
  })
  return () => posts
}

async function checkAdministrators(page: Page, email: string) {
  const count = countWrites(page)
  for (const [i, action] of ['任命', '撤销'].entries()) {
    const form = page.getByRole('form', { name: action + '平台管理员' })
    await expect(form.getByRole('textbox')).toHaveAccessibleName(new RegExp(action + '.*账号邮箱', 'u'))
    await expect(form.getByRole('textbox')).toHaveAccessibleDescription(/退出登录/u)
    await form.getByRole('textbox').fill(email)
    for (const accept of [false, true]) {
      const messages: string[] = []
      page.once('dialog', (dialog) => {
        messages.push(dialog.message())
        return accept ? dialog.accept() : dialog.dismiss()
      })
      await form.getByRole('button').press('Enter')
      expect(messages).toHaveLength(1)
      expect(messages[0]).toContain(action + '平台管理员')
      if (accept) await expect(page.getByText('更改已保存。')).toBeVisible()
      expect(count()).toBe(i + Number(accept))
    }
    await page.goto(new URL('/admin/roles', page.url()).href)
    await page.getByText('账号与平台管理员').press('Enter')
  }
}

async function checkIdentity(page: Page, first: string, second: string) {
  const panel = page.getByTestId('workflow-budget')
  const select = panel.getByLabel('运行成员')
  const options = await select.getByRole('option', { name: /合成作者/ }).allTextContents()
  expect(new Set(options).size).toBe(2)
  for (const text of options) expect(text.length).toBeLessThan(20)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: (value: string) => {
          document.body.dataset.copied = value
          return Promise.resolve()
        },
      },
    })
  })
  for (const id of [second, first]) {
    await select.selectOption(id)
    await expect(panel.getByText('尚未开通费用账户')).toBeVisible()
    const details = panel.getByText('查看完整成员编号')
    await expect(panel.getByText(id, { exact: true })).toBeHidden()
    await details.press('Enter')
    await expect(panel.getByText(id, { exact: true })).toBeVisible()
    await panel.getByRole('button', { name: '复制编号' }).press('Enter')
    await assertPageHealthy(page, '同名成员展开核对')
    if (id === first) await page.screenshot({ path: test.info().outputPath('full-id.png'), fullPage: true })
    await expect(page.locator('body')).toHaveAttribute('data-copied', id)
    await details.press('Enter')
  }
}
