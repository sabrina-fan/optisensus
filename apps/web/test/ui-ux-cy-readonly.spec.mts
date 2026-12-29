import { test, expect, type Page } from '@playwright/test'
import { startEditApprovalWebServices } from './support/cy-006-edit-approval-web-services.mts'
import {
  createProject,
  createSessionAccount,
  inviteMember,
  permissionApiRequest,
} from './support/permissions-web-api.mts'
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

test('CY-005/006/008 只读从长名空项目到已有审批和提案，保留浏览与返回', async ({ page }) => {
  const s = await startEditApprovalWebServices()
  try {
    const { empty, title, open, writes, blocked } = await readerSession(page, s)
    await open(empty.id, 'edit-approvals')
    await expect(page.getByTestId('edit-readonly-note')).toBeVisible()
    await expect(page.getByTestId('edit-flow-list')).toBeVisible()
    await capture(page, 'empty')
    await expect.soft(page.getByTestId('edit-create-panel')).toHaveCount(0, { timeout: 500 })
    await inspectHeader(page, 'edit-approvals', title)
    await open(empty.id, 'reference-proposals')
    await expect(page.getByTestId('reference-current-source')).toBeVisible()
    await capture(page, 'reference')
    await inspectHeader(page, 'reference', title)
    await expect.soft(page.getByTestId('reference-analyze-panel')).toHaveCount(0, { timeout: 500 })
    await expect
      .soft(page.getByRole('button', { name: /开始图文分析|使用此排版/u }))
      .toHaveCount(0, { timeout: 500 })
    await page.getByRole('button', { name: '浏览风格图鉴' }).press('Enter')
    await expect(page.getByRole('dialog', { name: '风格图鉴' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: '浏览风格图鉴' })).toBeFocused()
    await open(s.projectId, 'reference-proposals')
    await expect(page.getByTestId('reference-proposal-detail')).toBeVisible()
    await expect.soft(page.getByTestId('reference-proposal-editor')).toHaveCount(0, { timeout: 500 })
    await capture(page, 'proposal')
    await expect(page.getByTestId('reference-proposal-history')).toBeVisible()
    await expect(page.getByTestId('reference-activate')).toHaveCount(0)
    await open(s.projectId, 'edit-approvals')
    await expect(page.getByTestId('edit-detail-stage')).toBeVisible()
    await capture(page, 'approval')
    await expect(page.getByTestId('edit-layout-preview')).toHaveCount(3)
    await expect(page.getByTestId('edit-select-layout')).toHaveCount(0)
    await expect(page.getByTestId('edit-controls-panel')).toHaveCount(0)
    await page.getByTestId('edit-history-link').press('Enter')
    await expect(page.getByTestId('history-readonly-note')).toBeVisible()
    await capture(page, 'history')
    await expect(page.getByTestId('history-retention-hint')).not.toContainText('可恢复')
    await expect(page.getByTestId('history-detail-empty')).not.toContainText('可释放')
    await page.goBack()
    await expect(page.getByTestId('edit-detail-stage')).toBeVisible()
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
  const result = await permissionApiRequest(
    s.apiBase,
    '/v1/workbench/workspaces/' + s.workspaceId + '/workbenches/cy/projects/' + s.projectId + '/edits',
    {
      method: 'POST',
      cookie: s.cookie,
      body: { animationSnapshotId: s.snapshotId, proposalId: s.proposalId },
    },
  )
  expect(result.status).toBe(201)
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
