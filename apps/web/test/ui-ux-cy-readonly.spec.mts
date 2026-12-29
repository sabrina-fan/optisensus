import { test, expect, type Page } from '@playwright/test'
import { startEditApprovalWebServices } from './support/cy-006-edit-approval-web-services.mts'
import { createProject, createSessionAccount, inviteMember } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'

test.setTimeout(120000)
test.use({ trace: 'off', actionTimeout: 8000 })
async function capture(page: Page, state: string) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.screenshot({
        path: '../../.cache/ux-cy-gallery/readonly/' + state + '-' + colorScheme + '-' + width + '.png',
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
}

test('CY-005/006 审批和参考研究的长项目名可以用键盘展开且不挤压主标题', async ({ page }) => {
  const s = await startEditApprovalWebServices()
  try {
    const { empty, title, open, writes, blocked } = await readerSession(page, s)
    await open(empty.id, 'edit-approvals')
    await expect(page.getByTestId('edit-readonly-note')).toBeVisible()
    await expect(page.getByTestId('edit-flow-list')).toBeVisible()
    await capture(page, 'empty')
    await inspectHeader(page, 'edit-approvals', title)
    await open(empty.id, 'reference-proposals')
    await expect(page.getByTestId('reference-current-source')).toBeVisible()
    await capture(page, 'reference')
    await inspectHeader(page, 'reference', title)
    expect(writes).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function readerSession(page: Page, s: Awaited<ReturnType<typeof startEditApprovalWebServices>>) {
  const title = '城市夜景系列制作项目' + 'Studio2026'.repeat(5)
  const empty = await createProject(s.apiBase, s.cookie, s.workspaceId, 'cy', title)
  const viewer = await createSessionAccount(s.apiBase, 'review-reader@example.test', '审阅者')
  await inviteMember(s.apiBase, s.cookie, s.workspaceId, viewer.email, 'viewer')
  const blocked: string[] = [],
    writes: string[] = []
  await blockExternal(page, s.webBase, blocked, [new URL(s.platform.url).origin])
  await login(page, s.webBase, viewer.cookie)
  page.on('request', (r) => {
    if (r.method() !== 'GET' && !r.url().endsWith('/read-grants'))
      writes.push(r.method() + ' ' + new URL(r.url()).pathname)
  })
  const open = async (id: string, tool: string) => {
    await page.goto(s.webBase + '/workbench/cy/projects/' + id + '/' + tool + '?workspaceId=' + s.workspaceId)
  }
  return { empty, title, open, writes, blocked }
}

async function inspectHeader(page: Page, prefix: string, title: string) {
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading).toHaveText(prefix === 'reference' ? '参考片研究' : '截图与样片审批')
  const disclosure = page.getByTitle(title, { exact: true })
  const project = page.getByTestId(prefix + '-project-name')
  const workspace = page.getByTestId(prefix + '-workspace-name')
  await expect(project).toHaveText(title)
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const label of [heading, project, page.getByTestId(prefix + '-permission')]) {
      expect(
        await label.evaluate((el) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          return new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size
        }),
      ).toBe(1)
    }
    await disclosure.press('Enter')
    await expect(workspace).toBeVisible()
    expect(await project.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await disclosure.press('Space')
    await expect(workspace).toBeHidden()
    await expect(disclosure).toBeFocused()
  }
}
