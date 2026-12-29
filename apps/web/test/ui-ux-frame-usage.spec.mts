import { test, expect, type Page } from '@playwright/test'
import { startFrameWebServices, type FrameWebServices } from './support/frame-jobs-web-services.mts'
import { fetchJob, openFrameJobs, watchFrameJobs } from './support/frame-jobs-web-fixtures.mts'
import {
  clickReconcile,
  expectJobStatus,
  readJobIdentity,
  waitUntilIso,
} from './support/frame-jobs-web-common.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { screenSizes } from './support/ui-ux-block-sizes.mts'

async function pending(page: Page, s: FrameWebServices, projectId: string) {
  s.simulator.dropNextBeforePersist()
  await page.getByTestId('frame-attach-submit').press('Enter')
  await expectJobStatus(page, 'dispatching')
  const job = await fetchJob(s, projectId, (await readJobIdentity(page)).jobId)
  const rows = job.outbox as { operation: string; nextAttemptAt: string }[]
  await waitUntilIso(rows.find((entry) => entry.operation === 'submit')!.nextAttemptAt)
  s.simulator.failNextLookup('404')
  await clickReconcile(page)
  await expectJobStatus(page, 'awaiting_verification')
}

async function capture(page: Page, status: string) {
  const summary = page.getByTestId('frame-usage-summary')
  for await (const { width, colorScheme } of screenSizes(page)) {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({
      path: test.info().outputPath(status + '-' + width + '-' + colorScheme + '.png'),
      fullPage: true,
      animations: 'disabled',
    })
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await expect.soft(summary).toBeVisible({ timeout: 500 })
  await expect.soft(summary).toContainText(status, { timeout: 500 })
  await expect.soft(summary).toContainText('供应商费用', { timeout: 500 })
  if (status === '待核对') await expect.soft(summary).not.toContainText(/结算\s*0[. ]/u, { timeout: 500 })
  if (status === '已结算') {
    await expect(summary).toContainText('1200')
    await expect(summary).toContainText('0.000360 元')
  }
  await expect(page.getByTestId('frame-reservations')).toBeHidden()
  await page.getByText('执行记录与用量', { exact: true }).press('Enter')
  await expect(page.getByTestId('frame-reservations')).toBeVisible()
}

test('CY-007 已完成、失败和待核对均直接显示用量，展开账本不重派', async ({ page }) => {
  const s = await startFrameWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await loginBrowserAccount(page, s.webBase, s.account.email)
    const watch = watchFrameJobs(page)
    for (const status of ['已结算', '已释放', '待核对']) {
      const project = await s.createProject('取帧用量 ' + status)
      const loaded = page.waitForResponse(
        (r) =>
          r.request().method() === 'GET' &&
          r.url().includes('/api/cy/frame-jobs/') &&
          r.url().endsWith('/' + project.id + '/frame-jobs'),
        { timeout: 17000 },
      )
      await openFrameJobs(page, s, project.id)
      expect((await loaded).status()).toBe(200)
      if (status === '待核对') await pending(page, s, project.id)
      else {
        await page.getByTestId('frame-attach-submit').press('Enter')
        await expectJobStatus(page, 'accepted')
        const { executionId } = await readJobIdentity(page)
        if (status === '已结算') s.simulator.complete(executionId)
        else s.simulator.fail(executionId, 'PROVIDER_ERROR')
        await clickReconcile(page)
        await expectJobStatus(page, status === '已结算' ? 'succeeded' : 'failed')
      }
      await capture(page, status)
    }
    await watch.flush()
    expect(watch.createPosts).toHaveLength(3)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
