import { startFrameWebServices } from './support/frame-jobs-web-services.mts'
import { openFrameJobs, watchFrameJobs } from './support/frame-jobs-web-fixtures.mts'
import { clickReconcile, expectJobStatus, readJobIdentity } from './support/frame-jobs-web-common.mts'
import { assertSucceededOutput } from './support/frame-jobs-web-submit-checks.mts'

import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startFrameStudioWebServices, studioPagePath } from './support/frame-studio-web-services.mts'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  removeMember,
} from './support/permissions-web-api.mts'

async function screenshots(page: Page, info: TestInfo, mode: string) {
  for (const theme of ['light', 'dark'] as const)
    for (const width of [390, 820, 1440]) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
      await page.setViewportSize({ width, height: 900 })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await page.screenshot({ path: info.outputPath(mode + theme + width + '.png'), fullPage: true })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
}
test('CY 只读先看取帧记录，按编号找回、返回和撤权不产生写操作', async ({ page }, info) => {
  const s = await startFrameStudioWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    const email = 'frame-reader@example.test'
    const viewer = await createSessionAccount(s.apiBase, email, '合成只读成员')
    const invitation = await inviteMember(s.apiBase, s.account.cookie, s.workspaceId, email, 'viewer')
    await acceptInvitation(s.apiBase, viewer.cookie, invitation)
    const cookie = viewer.cookie.split(';')[0]!
    const i = cookie.indexOf('=')
    await page
      .context()
      .addCookies([{ name: cookie.slice(0, i), value: cookie.slice(i + 1), url: s.webBase }])
    const writes: string[] = []
    page.on('request', (r) => {
      if (r.method() !== 'GET' && r.url().includes('/frame-jobs')) writes.push(r.method())
    })
    const by = (id: string) => page.getByTestId(id)
    const path = s.webBase + studioPagePath(s.workspaceId, s.project.id).replace('&studio=1', '')
    await page.goto(path)
    await expect(by('frame-jobs-page')).toHaveAttribute('data-can-write', 'false')
    await expect(by('frame-history-empty')).toBeVisible()
    await screenshots(page, info, 'history')
    await expect.soft(by('frame-composer')).toHaveCount(0, { timeout: 500 })
    await expect.soft(by('frame-event-panel')).toHaveCount(0, { timeout: 500 })
    await expect.soft(by('frame-history-panel')).toContainText('只读', { timeout: 500 })
    const input = by('frame-recover-input')
    await input.fill('tsk_missing')
    await input.press('Enter')
    await expect(by('frame-action-error')).toBeVisible()
    await expect(input).toBeFocused()
    await by('frame-studio-mode-toggle').press('Enter')
    await expect(by('studio-history-empty')).toBeVisible()
    await screenshots(page, info, 'studio')
    await expect.soft(by('studio-history-panel')).toContainText('只读', { timeout: 500 })
    await page.getByRole('link', { name: '返回取帧任务', exact: true }).press('Enter')
    await expect(by('frame-history-panel')).toBeVisible()
    await removeMember(s.apiBase, s.account.cookie, s.workspaceId, viewer.userId)
    await page.reload()
    await expect(by('frame-jobs-denied')).toBeVisible()
    await expect(by('frame-recover-input')).toHaveCount(0)
    expect(writes).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('CY 取帧结果在任务编号与附图操作之前，参数可用键盘核对', async ({ page }, info) => {
  const s = await startFrameWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    const cookie = s.account.cookie.split(';')[0]!
    const i = cookie.indexOf('=')
    await page
      .context()
      .addCookies([{ name: cookie.slice(0, i), value: cookie.slice(i + 1), url: s.webBase }])
    const project = await s.createProject(
      '高原日出与沿海长镜头对照 4K 25fps ProjectVersion0123456789'.repeat(2),
    )
    await openFrameJobs(page, s, project.id)
    const watch = watchFrameJobs(page)
    const by = (id: string) => page.getByTestId(id)
    await expect(by('frame-attach-submit')).toBeEnabled()
    await by('frame-attach-submit').evaluate((e: HTMLButtonElement) => {
      e.click()
      e.click()
    })
    await expectJobStatus(page, 'accepted')
    const job = await readJobIdentity(page)
    s.simulator.complete(job.executionId)
    await clickReconcile(page)
    await expectJobStatus(page, 'succeeded')
    await assertSucceededOutput(page)
    await screenshots(page, info, 'result')
    const y = (id: string) => by(id).evaluate((e) => e.getBoundingClientRect().top)
    expect.soft(await y('frame-output-dimensions')).toBeLessThan(await y('frame-job-identity'))
    expect.soft(await y('frame-job-status')).toBeLessThan(await y('frame-composer'))
    await expect.soft(by('frame-request-meta')).toBeHidden({ timeout: 500 })
    await by('frame-composer').locator('summary').press('Enter', { timeout: 2000 })
    await expect(by('frame-request-point')).toBeVisible()
    await by('frame-job-card').getByText('来源版本与时间映射', { exact: true }).press('Enter')
    await expect(by('frame-job-mapping')).toBeVisible()
    await by('frame-job-card').getByText('查看对账明细', { exact: true }).press('Enter')
    await watch.flush()
    expect(watch.createPosts).toHaveLength(1)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
