import { captureThemes } from './support/ui-005-evidence.mts'
import { expect, test, type Page, type Locator } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startFrameStudioWebServices } from './support/frame-studio-web-services.mts'
import { studioPagePath } from './support/frame-studio-web-services.mts'
import { uploadSourceViaUi, waitForLocatable } from './support/frame-studio-web-flow-checks.mts'

test.use({ actionTimeout: 10000, trace: 'off', video: 'on', viewport: { width: 1440, height: 900 } })

test('UI-005 逐帧核对真实 PTS、缩放平移、展开恢复并附图返回', async ({ page }) => {
  const services = await startFrameStudioWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    const { cookie } = services.account
    const separator = cookie.indexOf('=')
    await page.context().addCookies([
      {
        name: cookie.slice(0, separator),
        value: cookie.slice(separator + 1).split(';')[0]!,
        url: services.webBase,
      },
    ])
    await page.goto(services.webBase + studioPagePath(services.workspaceId, services.project.id))
    const v1 = await uploadSourceViaUi(page, services.clipA.path, 'studio-synthetic-a.mp4')
    await waitForLocatable(page)
    const player = page.getByTestId('studio-player-panel')
    await verifyFrameSteps(page, player)
    await verifyViewport(page, player)
    await page.getByTestId('studio-attach-current').click()
    await expect(page.getByTestId('studio-attachment')).toHaveCount(1)
    await expect(page.getByTestId('studio-attachment')).toHaveAttribute('data-seconds', '0.042')
    await page.getByTestId('studio-upload-as-version').check()
    await uploadSourceViaUi(page, services.clipB.path, 'studio-synthetic-a.mp4')
    await expect(page.getByTestId('studio-source-version')).not.toHaveAttribute('data-version-id', v1)
    await waitForLocatable(page)
    await expect(page.getByTestId('studio-attachment')).toHaveCount(0)
    await page.getByRole('link', { name: '工程剪辑', exact: true }).click()
    await expect(page.getByTestId('editor-page')).toHaveAttribute('data-project-id', services.project.id)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function verifyFrameSteps(page: Page, player: Locator) {
  await player.getByRole('button', { name: '下一帧' }).click({ timeout: 5000 })
  await expect(page.getByTestId('studio-frame-position')).toHaveAttribute('data-frame-index', '1')
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '12500')
  await player.getByRole('button', { name: '上一帧' }).click()
  await waitForLocatable(page)
  await player.getByRole('button', { name: '下一帧' }).click()
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '12500')
  const scrub = player.getByRole('slider', { name: '取帧时间轴' })
  await expect(scrub).toHaveValue('1')
  await scrub.press('ArrowRight')
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '25000')
  await scrub.press('ArrowLeft')
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '12500')
  await page.getByTestId('studio-player').evaluate((el) => {
    ;(el as HTMLVideoElement).currentTime = 0.13
  })
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-ok', 'pending')
  await expect(page.getByTestId('studio-attach-current')).toBeDisabled()
  await expect(scrub).toHaveValue('3')
  await player.getByRole('button', { name: '上一帧' }).click()
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '25000')
  await scrub.press('ArrowLeft')
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '12500')
}

async function verifyViewport(page: Page, player: Locator) {
  const zoomOut = player.getByRole('button', { name: '缩小画面' })
  const reset = player.getByRole('button', { name: '恢复原始比例' })
  const zoomIn = player.getByRole('button', { name: '放大画面' })
  await zoomOut.click()
  await zoomOut.click()
  await expect(zoomOut).toBeDisabled()
  await expect(reset).toHaveText('50%')
  await expect(reset).toHaveAccessibleName(/50%/u)
  await reset.click()
  await expect(reset).toHaveAccessibleName(/100%/u)
  for (let i = 0; i < 12; i++) await zoomIn.click()
  await expect(zoomIn).toBeDisabled()
  await expect(reset).toHaveText('400%')
  await expect(reset).toHaveAccessibleName(/400%/u)
  await reset.click()
  await expect(reset).toHaveAccessibleName(/100%/u)
  await player.getByRole('button', { name: '放大画面' }).click()
  await player.getByRole('button', { name: '展开预览' }).click()
  await expect(player.getByRole('button', { name: '恢复预览' })).toBeVisible()
  const viewport = player.getByRole('region', { name: '视频画面' })
  await viewport.hover()
  await page.mouse.down()
  await page.mouse.move(420, 360, { steps: 6 })
  await page.mouse.up()
  expect(await viewport.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  await page.screenshot({ path: '../../.cache/ui005/frame-expanded.png' })
  await page.keyboard.press('Escape')
  await expect(player.getByRole('button', { name: '展开预览' })).toBeFocused()
  await captureThemes(page, viewport, 'frame')
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '12500')
}
