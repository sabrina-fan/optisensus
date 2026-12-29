import {
  uploadSourceViaUi,
  waitForLocatable,
  waitForJobSucceeded,
} from './support/frame-studio-web-flow-checks.mts'
import { startFrameWebServices } from './support/frame-jobs-web-services.mts'
import { openAfterHistory, watchFrameJobs } from './support/frame-jobs-web-fixtures.mts'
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
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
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
    await expect(
      page.getByRole('region', { name: '取帧记录与恢复' }).getByTestId('frame-recover-input'),
    ).toBeVisible({ timeout: 1000 })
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
    await openAfterHistory(page, s, project.id)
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
    await expect.soft(by('frame-composer').getByText(/图片已满/)).toHaveCount(1, { timeout: 500 })
    await expect.soft(by('frame-job-usage-section')).toBeHidden({ timeout: 500 })
    await expect(by('frame-execution-id')).toHaveText(job.executionId)
    await expect.soft(by('frame-event-item').first()).toBeHidden({ timeout: 500 })
    await by('frame-job-card').getByText('执行记录与用量', { exact: true }).press('Enter', { timeout: 2000 })
    await expect(by('frame-execution-id')).toBeVisible()
    await expect(by('frame-job-usage-section')).toBeVisible()
    await by('frame-event-panel').locator('summary').press('Enter')
    await expect(by('frame-event-item').first()).toBeVisible()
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

test('CY 编辑取帧在预览旁确认附图、键盘提交与查看结果', async ({ page }, info) => {
  const s = await startFrameStudioWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    const cookie = s.account.cookie.split(';')[0]!
    const i = cookie.indexOf('=')
    await page
      .context()
      .addCookies([{ name: cookie.slice(0, i), value: cookie.slice(i + 1), url: s.webBase }])
    const by = (id: string) => page.getByTestId(id)
    await page.goto(s.webBase + studioPagePath(s.workspaceId, s.project.id))
    await uploadSourceViaUi(page, s.clipA.path, 'studio-synthetic-a.mp4')
    await waitForLocatable(page)
    const attach = by('studio-attach-current')
    const submit = by('studio-submit')
    await attach.press('Enter')
    await expect(submit).toBeEnabled()
    await checkTimeline(page, info)
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await checkPanelOrder(page, width)
      await attach.scrollIntoViewIfNeeded()
      const y = async (id: string) => by(id).evaluate((e) => e.getBoundingClientRect().top)
      expect.soft(await y('studio-submit')).toBeLessThan(await y('studio-attachments-panel'))
      await expect(by('studio-attachment')).toHaveCount(1)
    }
    await submit.press('Enter')
    await waitForJobSucceeded(page)
    await expect(by('frame-usage-summary')).toBeVisible()
    await expect(by('frame-usage-summary')).toContainText('0.000360 元')
    await expect(by('studio-job-reservations')).toBeHidden()
    await expect(by('studio-preview-issue')).toBeEnabled()
    await by('studio-preview-issue').press('Enter')
    await expect(by('studio-preview-image')).toBeVisible()
    await screenshots(page, info, 'done')
    await page.setViewportSize({ width: 390, height: 900 })
    await by('studio-player-panel')
      .getByRole('link', { name: '查看当前任务' })
      .press('Enter', { timeout: 2000 })
    await expect(by('studio-job-panel')).toBeFocused()
    await expect(by('studio-job-panel')).toBeInViewport()
    await expect(by('studio-job-events')).toBeHidden()
    await by('studio-job-panel').getByText('用量与任务动态', { exact: true }).press('Enter')
    await expect(by('studio-job-events')).toBeVisible()
    await by('studio-job-panel').getByText('取帧参数与输出登记', { exact: true }).press('Enter')
    await expect(by('studio-output-registration')).toBeVisible()
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function checkTimeline(page: Page, info: TestInfo) {
  const player = page.getByRole('region', { name: '播放器', exact: true }).getByTestId('studio-player')
  await expect(player).toBeVisible({ timeout: 1000 })
  const timeline = page.getByRole('region', { name: '时间线', exact: true })
  const slider = timeline.getByRole('slider', { name: '取帧时间轴' })
  await expect(timeline.getByTestId('studio-point-seconds')).toBeVisible()
  await slider.focus()
  const node = await player.elementHandle()
  const time = await player.evaluate((v: HTMLVideoElement) => v.currentTime)
  const requests: string[] = []
  const record = (r: import('@playwright/test').Request) => {
    if (r.url().includes('/api/')) requests.push(r.method() + ' ' + new URL(r.url()).pathname)
  }
  page.on('request', record)
  await screenshots(page, info, 'attached')
  await expect(slider).toBeFocused()
  expect(await node!.evaluate((el) => el.isConnected)).toBe(true)
  expect(await player.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(time, 4)
  page.off('request', record)
  expect(requests).toEqual([])
}

async function checkPanelOrder(page: Page, width: number) {
  const bounds = async (id: string) =>
    page.getByTestId('studio-' + id).evaluate((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect()
      return { left, right, top, bottom }
    })
  const source = await bounds('source-panel')
  const player = await bounds('player')
  const job = await bounds('job-panel')
  if (width === 1440) {
    expect(source.left).toBeGreaterThanOrEqual(player.right)
    expect(job.top).toBeGreaterThanOrEqual(source.bottom)
  } else {
    expect(player.top).toBeGreaterThanOrEqual(source.bottom)
    expect(job.top).toBeGreaterThanOrEqual((await bounds('attachments-panel')).bottom)
  }
}
