import { expect, type Locator, type Page } from '@playwright/test'
import { manuscriptScreenshot, type ManuscriptWebServices } from './cy-013-manuscript-services.mts'

type ExpectedSegment = { kind: 'source' | 'insertion'; from: string; to: string }

async function expectSegments(locator: Locator, expected: readonly ExpectedSegment[]): Promise<void> {
  await expect(locator).toHaveCount(expected.length)
  for (let index = 0; index < expected.length; index += 1) {
    const item = expected[index]
    if (!item) throw new Error('missing expected segment')
    const segment = locator.nth(index)
    await expect(segment).toHaveAttribute('data-kind', item.kind)
    await expect(segment).toHaveAttribute('data-from-frame', item.from)
    await expect(segment).toHaveAttribute('data-to-frame', item.to)
  }
}

async function verifyOldRevisionZero(page: Page, services: ManuscriptWebServices): Promise<void> {
  const itemZero = page.locator('[data-testid="manuscript-history-item"][data-revision="0"]')
  await itemZero.getByTestId('manuscript-history-select').click()
  const detail = page.getByTestId('manuscript-detail')
  await expect(detail).toHaveAttribute('data-revision', '0')
  await expect(detail.getByTestId('manuscript-detail-title')).toContainText('修订 0 · 初版原稿')
  await expect(itemZero).toHaveAttribute('data-active', 'true')
  const insertions = detail.getByTestId('manuscript-detail-insertion')
  await expect(insertions).toHaveCount(1)
  await expect(insertions.nth(0)).toHaveAttribute('data-start-frame', '30')
  await expect(insertions.nth(0)).toHaveAttribute('data-end-frame', '127')
  await expect(insertions.nth(0)).toHaveAttribute('data-asset-id', services.imageAssetId)
  await expect(insertions.nth(0)).toHaveAttribute('data-label', '用户提供的截图')
  const segments = detail.getByTestId('manuscript-plan-segment')
  await expectSegments(segments, [
    { kind: 'source', from: '0', to: '30' },
    { kind: 'insertion', from: '30', to: '127' },
    { kind: 'source', from: '127', to: '150' },
  ])
  await expect(segments.nth(1)).toHaveAttribute('data-label', '用户提供的截图')
  await manuscriptScreenshot(page, '08-old-revision-0-retained.png')
}

async function verifyReloadedRevisionOne(page: Page, services: ManuscriptWebServices): Promise<void> {
  const detail = page.getByTestId('manuscript-detail')
  await expect(page.getByTestId('manuscript-current-revision')).toHaveAttribute('data-revision', '1', {
    timeout: 20000,
  })
  await expect(detail).toHaveAttribute('data-revision', '1')
  await expect(detail.getByTestId('manuscript-detail-title')).toContainText(
    '修订 1 · 修订原稿 · 自动匹配 · 插图 2 张',
  )
  const detailCues = detail.getByTestId('manuscript-detail-cue')
  await expect(detailCues).toHaveCount(2)
  await expect(detailCues.nth(0)).toContainText('今天去公园，')
  await expect(detailCues.nth(1)).toContainText('看到一只小猫。')
  const detailInsertions = detail.getByTestId('manuscript-detail-insertion')
  await expect(detailInsertions).toHaveCount(2)
  await expect(detailInsertions.nth(0)).toHaveAttribute('data-start-frame', '38')
  await expect(detailInsertions.nth(0)).toHaveAttribute('data-asset-id', services.imageAssetId)
  await expect(detailInsertions.nth(1)).toHaveAttribute('data-start-frame', '135')
  await expect(detailInsertions.nth(1)).toHaveAttribute('data-asset-id', services.secondImageAssetId)
  const cueInputs = page.getByTestId('manuscript-cue-text')
  await expect(cueInputs.nth(0)).toHaveValue('今天去公园，')
  await expect(cueInputs.nth(1)).toHaveValue('看到一只小猫。')
  const rows = page.getByTestId('manuscript-insertion-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0).getByTestId('manuscript-insertion-frame')).toHaveAttribute(
    'data-start-frame',
    '38',
  )
  await expect(rows.nth(0).getByTestId('manuscript-insertion-at')).toHaveValue('1.25')
  await expect(rows.nth(0).getByTestId('manuscript-insertion-duration')).toHaveValue('2')
  await expect(rows.nth(0).getByTestId('manuscript-insertion-label')).toHaveValue('第二张书页')
  await expect(rows.nth(1).getByTestId('manuscript-insertion-frame')).toHaveAttribute(
    'data-start-frame',
    '135',
  )
  await expect(rows.nth(1).getByTestId('manuscript-insertion-at')).toHaveValue('4.5')
  await expect(rows.nth(1).getByTestId('manuscript-insertion-label')).toHaveValue('第二张截图')
  const paragraphs = page.getByTestId('manuscript-paragraph')
  await expect(paragraphs).toHaveCount(2)
  await expect(paragraphs.nth(0)).toContainText('今天去公园,看到一只猫。')
  await expect(paragraphs.nth(1)).toContainText('第二段，标点正确。')
  await manuscriptScreenshot(page, '09-reloaded-revision-1.png')
}

export async function verifyHistoryAndReload(page: Page, services: ManuscriptWebServices): Promise<void> {
  await verifyOldRevisionZero(page, services)
  await page.getByTestId('manuscript-view-latest').click()
  await expect(page.getByTestId('manuscript-detail')).toHaveAttribute('data-revision', '1')
  await expect(page.getByTestId('manuscript-view-latest')).toHaveCount(0)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('manuscript-page')).toBeVisible()
  await verifyReloadedRevisionOne(page, services)
}
