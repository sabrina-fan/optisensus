import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { openAnimation } from './support/cy-003-animation-flow.mts'
import { startAnimationWebServices } from './support/animation-web-services.mts'

async function createSnapshot(page: Page, frames: number, count: number, previousId = ''): Promise<string> {
  await page.getByTestId('animation-frames').fill(String(frames))
  await page.getByTestId('animation-create-snapshot').click()
  await expect(page.getByTestId('animation-snapshot-count')).toHaveText(`${count} 个快照`)
  const active = page.locator('[data-testid="animation-snapshot-item"][data-active="true"]')
  if (previousId) await expect(active).not.toHaveAttribute('data-snapshot-id', previousId)
  await expect(active).toHaveAttribute('data-active', 'true')
  const snapshotId = await active.getAttribute('data-snapshot-id')
  expect(snapshotId).toBeTruthy()
  await expect(page.getByTestId('animation-snapshot-detail')).toHaveAttribute(
    'data-snapshot-id',
    snapshotId ?? '',
  )
  return snapshotId ?? ''
}

test('CY 动画渲染回执迟到时不覆盖用户后选的快照详情', async ({ page }) => {
  const services = await startAnimationWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [new URL(services.platform.url).origin])
    await openAnimation(page, services)

    const firstId = await createSnapshot(page, 2, 1)
    const secondId = await createSnapshot(page, 4, 2, firstId)
    expect(secondId).not.toBe(firstId)

    const firstItem = page.locator(`[data-testid="animation-snapshot-item"][data-snapshot-id="${firstId}"]`)
    const secondItem = page.locator(`[data-testid="animation-snapshot-item"][data-snapshot-id="${secondId}"]`)
    const detail = page.getByTestId('animation-snapshot-detail')

    await firstItem.click()
    await expect(detail).toHaveAttribute('data-snapshot-id', firstId)

    let firstDetailReads = 0
    page.on('request', (request) => {
      if (request.method() !== 'GET') return
      if (new URL(request.url()).pathname.endsWith(`/animations/snapshots/${firstId}`)) {
        firstDetailReads += 1
      }
    })

    let markRendered: () => void = () => {}
    const rendered = new Promise<void>((resolve) => {
      markRendered = resolve
    })
    let releaseRender: () => void = () => {}
    const renderGate = new Promise<void>((resolve) => {
      releaseRender = resolve
    })
    let markFulfilled: () => void = () => {}
    const fulfilled = new Promise<void>((resolve) => {
      markFulfilled = resolve
    })

    await page.route(`**/animations/snapshots/${firstId}/preview`, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      const response = await route.fetch()
      markRendered()
      await renderGate
      await route.fulfill({ response })
      markFulfilled()
    })

    await page.getByTestId('animation-preview-button').click()
    await rendered
    await secondItem.click()
    await expect(detail).toHaveAttribute('data-snapshot-id', secondId)
    releaseRender()
    await fulfilled
    await page.waitForTimeout(500)

    await expect(detail).toHaveAttribute('data-snapshot-id', secondId)
    await expect(secondItem).toHaveAttribute('data-active', 'true')
    expect(firstDetailReads).toBe(0)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
