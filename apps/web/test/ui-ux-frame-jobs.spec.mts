import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startFrameStudioWebServices, studioPagePath } from './support/frame-studio-web-services.mts'
import { uploadSourceViaUi, waitForLocatable } from './support/frame-studio-web-flow-checks.mts'

test.use({ trace: 'off', actionTimeout: 10000 })

async function inspect(page: Page, name: string) {
  const area = page.getByTestId('frame-jobs-page')
  await expect(area).toBeVisible()
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({
      colorScheme,
      reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
    })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      await page.screenshot({
        path: '../../.cache/ux-frame-jobs/' + name + '-' + colorScheme + '-' + width + '.png',
        fullPage: true,
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      expect.soft(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    }
  }
  expect
    .soft(await area.innerText())
    .not.toMatch(/Last-Event-ID|requestVideoFrameCallback|intentKey|jobId|SSE/u)
}

test('CY 取帧与任务找回保留键盘操作、诊断和失败恢复', async ({ page }) => {
  const services = await startFrameStudioWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    const { cookie } = services.account
    const split = cookie.indexOf('=')
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1).split(';')[0]!,
        url: services.webBase,
      },
    ])
    const studio = services.webBase + studioPagePath(services.workspaceId, services.project.id)
    await page.goto(studio.replace('&studio=1', ''))
    await inspect(page, 'history')
    const query = page.getByTestId('frame-recover-input')
    await query.fill('tsk_missing')
    await query.press('Enter')
    await expect(page.getByTestId('frame-action-error')).toBeVisible()
    await expect(page.getByTestId('frame-action-error')).not.toContainText('jobId')
    await page.getByTestId('frame-studio-mode-toggle').click()
    await inspect(page, 'empty')
    await uploadSourceViaUi(page, services.clipA.path, 'studio-synthetic-a.mp4')
    await waitForLocatable(page)
    await inspect(page, 'studio')
    await verifyPreview(page)
    await page.getByTestId('studio-attach-current').click()
    await expect(page.getByTestId('studio-attachment')).toHaveCount(1)
    await page.getByRole('link', { name: '查看取帧记录' }).click()
    await expect(page.getByTestId('studio-history-panel')).toBeInViewport()
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function verifyPreview(page: Page) {
  const player = page.getByTestId('studio-player-panel')
  const expand = player.getByRole('button', { name: '展开预览' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expand.press('Enter')
  const dialog = page.getByRole('dialog', { name: '视频预览' })
  await expect(dialog).toBeVisible()
  expect(
    await dialog.evaluate(
      (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length,
    ),
  ).toBe(0)
  await page.screenshot({ path: '../../.cache/ux-frame-jobs/expanded-390.png' })
  await dialog.getByRole('button', { name: '缩小画面' }).press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: '下一帧' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(expand).toBeFocused()
  await player.getByText('定位详情', { exact: true }).press('Enter')
  await expect(page.getByTestId('studio-frame-mapping')).toBeVisible()
  const point = page.getByTestId('studio-point-seconds')
  await point.fill('0.04167')
  await expect(page.getByTestId('studio-attach-current')).toBeDisabled()
  await point.press('Enter')
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '12500')
}
