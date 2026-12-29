import { expect, type Page } from '@playwright/test'
import {
  createProject,
  createWorkspace,
  grantEntitlement,
  revokeEntitlement,
} from './permissions-web-api.mts'
import { uploadPdf } from './cy-011-book-studio-flow.mts'

export async function keyboardPair(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  const samples = [
    ['audios', '配音', 'wav', 'audio/wav'],
    ['scripts', '文案', 'txt', 'text/plain'],
    ['inserts', '截图', 'png', 'image/png'],
  ] as const
  for (const [kind, label, ext, mimeType] of samples) {
    const picker = by('creation-pair-' + kind)
    await expect(picker).toBeEnabled()
    await picker.focus()
    await expect.soft(picker).toHaveAccessibleName(new RegExp('选择' + label), { timeout: 800 })
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), picker.press('Enter')])
    await chooser.setFiles({ name: '01.' + ext, mimeType, buffer: Buffer.from('demo') })
    await expect(by('creation-pairing')).toHaveAttribute('data-busy', 'false')
  }
  await expect(by('creation-pair-script-status')).toContainText('01.txt')
  await expect(by('creation-pair-insert-status')).toContainText('01.png')
}

export async function unmatchInsert(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  await by('creation-pair-insert-choice').selectOption('none')
  await expect(by('creation-pair-insert-status')).toContainText('未匹配')
}

export async function awayAndBack(page: Page, opus: string) {
  const option = page.getByTestId('creation-style-' + opus)
  const image = option.getByRole('img')
  await option.scrollIntoViewIfNeeded()
  await expect(image).toHaveJSProperty('naturalWidth', 240)
  const url = await image.getAttribute('src')
  await option.locator('input').check()
  await page.getByTestId('book-studio-book-select').scrollIntoViewIfNeeded()
  await expect.soft(image).toHaveCount(0, { timeout: 1300 })
  expect
    .soft(
      await page.evaluate(async (src) => {
        if (!src) return false
        try {
          await fetch(src)
          return true
        } catch {
          return false
        }
      }, url),
    )
    .toBe(false)
  await option.scrollIntoViewIfNeeded()
  await expect(image).toHaveJSProperty('naturalWidth', 240)
  expect.soft(await image.getAttribute('src')).not.toBe(url)
  await expect(option.locator('input')).toBeChecked()
}

async function otherSpace(page: Page, apiBase: string) {
  const session = (await page.context().cookies(page.url())).find(
    (item) => item.name === 'better-auth.session_token',
  )
  if (!session) throw new Error('缺少合成会话')
  const cookie = session.name + '=' + session.value
  const ws = await createWorkspace(apiBase, 'web-cy-011-owner@example.test', '第二个图书空间')
  await grantEntitlement(apiBase, cookie, ws, 'cy')
  const project = await createProject(apiBase, cookie, ws, 'cy', '图书隔离')
  await page.goto(
    new URL('/workbench/cy/projects/' + project.id + '/books?workspaceId=' + ws, page.url()).href,
  )
  await expect(page.getByTestId('book-studio-empty')).toBeVisible()
  await uploadPdf(page)
  await page.getByTestId('creation-mode-pick').click()
  await expect(page.getByTestId('creation-style-count')).toHaveText('已选 0/30')
  await expect(page.getByTestId('creation-pair-row')).toHaveCount(0)
  return { ws, cookie }
}

export async function changeAccess(page: Page, opus: string, apiBase: string, replace: () => Promise<void>) {
  const { ws, cookie } = await otherSpace(page, apiBase)
  const option = page.getByTestId('creation-style-' + opus)
  const image = option.getByRole('img')
  const read = page.waitForResponse(
    (r) => r.url().includes(ws + '/workbenches/cy/bundles/') && r.url().includes('poster'),
  )
  await page.getByTestId('creation-style-search').fill(opus)
  await option.scrollIntoViewIfNeeded()
  await expect(image).toHaveJSProperty('naturalWidth', 240)
  const response = await read
  expect(response.status()).toBe(200)
  const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await revokeEntitlement(apiBase, cookie, ws, 'cy')
  expect((await page.request.get(response.url())).status()).toBe(403)
  const denied = page.waitForResponse((r) => r.url().endsWith('/cy/bundles') && r.status() === 403)
  await focus()
  await denied
  await expect(image).toHaveCount(0)
  await grantEntitlement(apiBase, cookie, ws, 'cy')
  await focus()
  await expect(image).toHaveJSProperty('naturalWidth', 240)
  await replace()
  await focus()
  await expect(option).toContainText('图鉴封面 · v2')
  await expect(image).toHaveJSProperty('naturalWidth', 1)
  await expect(option.locator('input')).not.toBeChecked()
}

export async function checkActionContrast(page: Page) {
  const start = page.getByTestId('creation-submit')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    const contrast = await start.evaluate((el) => {
      const css = getComputedStyle(el)
      function luminance(rgb: string) {
        const linear = rgb
          .match(/\d+/gu)!
          .map((v) => Number(v) / 255)
          .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722
      }
      const a = luminance(css.color),
        b = luminance(css.backgroundColor)
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    })
    expect.soft(contrast, colorScheme).toBeGreaterThanOrEqual(4.5)
  }
}
