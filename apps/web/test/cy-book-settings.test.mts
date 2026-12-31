import { studioPdf } from '../../api/test/support/book-studio-fixture.mts'
import { assignMemberByEmail, revokeEntitlement } from './support/permissions-web-api.mts'
import type { StudioWebServices } from './support/cy-011-book-studio-flow.mts'

import { test } from 'node:test'
import { expect, type Page } from '@playwright/test'
import { openBatchHtml, withStudio } from './support/cy-batch-browser.mts'

async function edit(page: Page) {
  const shelf = page.locator('#book-pages')
  if ((await shelf.getAttribute('open')) === null) await shelf.locator('summary').click()
  await expect(page.getByRole('button', { name: '编辑图书资料' })).toBeVisible()
  await page.getByRole('button', { name: '编辑图书资料' }).click()
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function changeAll(page: Page) {
  await page.getByLabel('书名', { exact: true }).fill('山海之间')
  await page.getByLabel('封面页').fill('5')
  await page.getByLabel('关键词').fill('山川，河流')
  await page.getByLabel('每日启用').check()
  await page.getByLabel('每日时间').fill('18:09')
}
async function save(page: Page, status = 200) {
  const response = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/cy/books/'),
  )
  await button(page, '保存设置').click()
  const result = await response
  expect(result.status()).toBe(status)
  return result.request().postDataJSON() as Record<string, unknown>
}
const settings = {
  title: '山海之间',
  coverPage: 5,
  keywords: ['山川', '河流'],
  dailyEnabled: true,
  dailyTime: '18:09',
}

const title = (page: Page) => page.getByLabel('书名', { exact: true })
const saved = (page: Page) => expect(page.getByTestId('book-studio-notice')).toContainText('图书设置已保存')
const selected = (page: Page) => page.getByTestId('book-studio-book-select')
async function verifyFields(page: Page, name: string, enabled = true) {
  await expect(title(page)).toHaveValue(name)
  await expect(page.getByLabel('封面页')).toHaveValue('5')
  await expect(page.getByLabel('关键词')).toHaveValue('山川，河流')
  await expect(page.getByLabel('每日启用')).toBeChecked({ checked: enabled })
  await expect(page.getByLabel('每日时间')).toHaveValue('18:09')
}

async function independent(page: Page, services: StudioWebServices) {
  const html = await openBatchHtml(page, services, 'cy-book-settings')
  await expect(html.locator('output')).toHaveText('已读取图书资料')
  await changeAll(html)
  const patch = await save(html)
  expect(patch).toEqual({ ...settings, expectedVersion: expect.any(Number) })
  await expect(html.locator('output')).toHaveText('图书设置已保存')
  await html.reload()
  await verifyFields(html, settings.title)
  await html.locator('main').screenshot({ path: '../../.cache/settings/html.png' })
  await title(html).fill('暂存')
  await button(html, '取消').click()
  await verifyFields(html, settings.title)
  await edit(page)
  await changeAll(page)
  expect(await save(page, 412)).toEqual(patch)
  await expect(page.getByTestId('book-studio-error')).toContainText('版本已变化')
  await expect(page.getByTestId('book-studio-notice')).toHaveCount(0)
  await button(page, '重新加载').click()
  await expect(page.getByTestId('book-studio-book-title')).toHaveText(settings.title)
  await edit(page)
  await verifyFields(page, settings.title)
  return html
}

async function validateForm(page: Page) {
  await title(page).fill('   ')
  await page.getByLabel('封面页').fill('7')
  await page.getByLabel('每日时间').fill('')
  await page.getByLabel('关键词').fill('，')
  for (const hint of ['请输入书名', '整数页码', '请选择有效时间', '请填写 1 至 8'])
    await expect(page.getByText(hint)).toBeVisible()
  await expect(button(page, '保存设置')).toBeDisabled()
  await button(page, '取消').click()
  await edit(page)
  await verifyFields(page, settings.title)
}

async function roundTrip(page: Page, html: Page) {
  const script = page.getByTestId('book-studio-script-input')
  await script.fill('保留未保存的稿件')
  await title(page).fill('潮汐手记')
  const { expectedVersion } = await save(page)
  expect(typeof expectedVersion).toBe('number')
  await saved(page)
  await expect(script).toHaveValue('保留未保存的稿件')
  await title(html).fill('旧窗口')
  expect(await save(html, 412)).toEqual({ title: '旧窗口', expectedVersion })
  await expect(html.locator('output')).toContainText('版本已变化')
  await button(html, '重新加载').click()
  await verifyFields(html, '潮汐手记')
  await edit(page)
  await page.getByLabel('每日启用').uncheck()
  expect(await save(page)).toEqual({ dailyEnabled: false, expectedVersion: Number(expectedVersion) + 1 })
  await saved(page)
  await page.reload()
  await edit(page)
  await verifyFields(page, '潮汐手记', false)
}

async function otherBook(page: Page) {
  const first = await selected(page).inputValue()
  await page
    .getByTestId('book-studio-pdf-input')
    .setInputFiles({ name: '合成续集.pdf', mimeType: 'application/pdf', buffer: studioPdf() })
  await expect(page.getByTestId('book-studio-book-title')).toHaveText('合成图书', { timeout: 45000 })
  const second = await selected(page).inputValue()
  expect(first).not.toBe(second)
  await edit(page)
  await changeAll(page)
  await page.getByTestId('book-studio-overview').screenshot({ path: '../../.cache/settings/react.png' })
  expect(await save(page)).toEqual({ ...settings, expectedVersion: expect.any(Number) })
  await saved(page)
  await page.getByTestId('book-studio-overview').screenshot({ path: '../../.cache/settings/saved.png' })
  await edit(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const form = page.locator('#book-pages form')
  await expect(form).toBeVisible()
  expect(await form.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  await form.screenshot({ path: '../../.cache/settings/mobile.png' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await title(page).fill('未保存')
  await selected(page).selectOption(first)
  await expect(page.getByTestId('book-studio-book-title')).toHaveText('潮汐手记')
  await edit(page)
  await verifyFields(page, '潮汐手记', false)
  await selected(page).selectOption(second)
  await expect(page.getByTestId('book-studio-book-title')).toHaveText(settings.title)
  await edit(page)
  await verifyFields(page, settings.title)
}

async function wrongReceipt(page: Page) {
  await page.route(
    '**/cy/books/*',
    async (route) => {
      const response = await route.fetch()
      const data = (await response.json()) as { book: { version: number } }
      data.book.version++
      await route.fulfill({ response, json: data })
    },
    { times: 1 },
  )
  await title(page).fill('回执核对')
  await save(page)
  await expect(page.getByTestId('book-studio-error')).toContainText('回执不符')
  await expect(page.getByTestId('book-studio-notice')).toHaveCount(0)
  await button(page, '重新加载').click()
  await expect(page.getByTestId('book-studio-book-title')).toHaveText('回执核对')
}

async function revoked(page: Page, html: Page, services: StudioWebServices) {
  await edit(page)
  await title(page).fill('无权修改')
  await title(html).fill('拒绝更新')
  await assignMemberByEmail(services.apiBase, services.workspaceId, services.email, 'viewer')
  await save(page, 403)
  await expect(page.getByTestId('book-studio-error')).toBeVisible()
  await expect(page.getByTestId('book-studio-notice')).toHaveCount(0)
  const id = await selected(page).inputValue()
  await page.reload()
  await expect(page.getByTestId('book-studio-readonly-note')).toBeVisible()
  await selected(page).selectOption(id)
  await expect(page.getByTestId('book-studio-book-title')).toHaveText('回执核对')
  await expect(button(page, '编辑图书资料')).toHaveCount(0)
  await revokeEntitlement(services.apiBase, '', services.workspaceId, 'cy')
  await button(html, '保存设置').click()
  await expect(html.locator('main')).toContainText('访问权限已变更')
}

test('CY-BOOK-SETTINGS 书架设置', { timeout: 240000 }, () =>
  withStudio(async (page, services) => {
    page.setDefaultTimeout(12000)
    const patches: unknown[] = []
    page.context().on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().includes('/cy/books/'))
        patches.push(request.postDataJSON())
    })
    const html = await independent(page, services)
    await validateForm(page)
    expect(patches).toHaveLength(2)
    await roundTrip(page, html)
    expect(patches[2]).toEqual({ title: '潮汐手记', expectedVersion: expect.any(Number) })
    await otherBook(page)
    await wrongReceipt(page)
    expect(patches).toHaveLength(7)
    await revoked(page, html, services)
  }),
)
