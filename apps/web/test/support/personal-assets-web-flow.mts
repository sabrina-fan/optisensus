import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { WebPersonalPackage } from './personal-assets-web-fixtures.mts'
import { waitForVideosPlayable } from './personal-assets-web-fixtures.mts'

export type ReceiptAttrs = {
  receiptId: string
  revision: string
  digest: string
  entryCount: string
}

export type CardEntry = {
  id: string
  kind: string
  sha256: string
  assetVersionId: string
  title: string
}

export async function openIcWorkbench(page: Page, webBase: string, workspaceId: string): Promise<void> {
  await page.goto(`${webBase}/workbench/ic?workspaceId=${encodeURIComponent(workspaceId)}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('personal-assets-panel')).toBeVisible()
  await expect(page.getByTestId('personal-receipt')).toBeVisible()
}

export async function receiptOf(page: Page): Promise<ReceiptAttrs> {
  const receipt = page.getByTestId('personal-receipt')
  await expect(receipt).toBeVisible()
  return {
    receiptId: (await receipt.getAttribute('data-receipt-id')) ?? '',
    revision: (await receipt.getAttribute('data-revision')) ?? '',
    digest: (await receipt.getAttribute('data-digest')) ?? '',
    entryCount: (await receipt.getAttribute('data-entry-count')) ?? '',
  }
}

export async function collectEntries(page: Page): Promise<CardEntry[]> {
  const cards = page.getByTestId('personal-asset-item')
  const count = await cards.count()
  const entries: CardEntry[] = []
  for (let index = 0; index < count; index += 1) {
    const card = cards.nth(index)
    entries.push({
      id: (await card.getAttribute('data-entry-id')) ?? '',
      kind: (await card.getAttribute('data-kind')) ?? '',
      sha256: (await card.getAttribute('data-sha256')) ?? '',
      assetVersionId: (await card.getAttribute('data-asset-version-id')) ?? '',
      title: (await card.getByTestId('personal-asset-title').innerText()).trim(),
    })
  }
  return entries
}

export async function waitForImagesReady(page: Page, expected: number): Promise<void> {
  await expect(page.getByTestId('personal-asset-image')).toHaveCount(expected, { timeout: 15000 })
  await page.waitForFunction(
    (count) => {
      const images = [
        ...document.querySelectorAll<HTMLImageElement>('img[data-testid="personal-asset-image"]'),
      ]
      return images.length === count && images.every((image) => image.complete && image.naturalWidth > 0)
    },
    expected,
    { timeout: 15000 },
  )
}

export async function waitForLibraryReady(
  page: Page,
  counts: { total: number; videos: number; images: number },
): Promise<void> {
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(counts.total, { timeout: 15000 })
  await waitForVideosPlayable(page, counts.videos)
  await waitForImagesReady(page, counts.images)
}

export async function importThroughUi(page: Page, archive: Buffer, expectedTotal: number): Promise<void> {
  await page.getByTestId('personal-import-input').setInputFiles({
    name: '我的素材.zip',
    mimeType: 'application/zip',
    buffer: archive,
  })
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(expectedTotal, { timeout: 20000 })
  await expect(page.getByTestId('personal-assets-notice')).toContainText('已导入 4 条素材')
}

export function assertSharedVideoShape(entries: readonly CardEntry[], fixture: WebPersonalPackage): void {
  const videos = entries.filter((entry) => entry.kind === 'video')
  const images = entries.filter((entry) => entry.kind === 'image')
  assert.ok(videos.length > 0)
  assert.ok(videos.every((entry) => entry.sha256 === fixture.videoSha))
  assert.ok(images.every((entry) => entry.sha256 === fixture.pngSha))
}

export function assertEntriesMatch(left: readonly CardEntry[], right: readonly CardEntry[]): void {
  assert.deepEqual(
    left.map((entry) => [entry.id, entry.kind, entry.sha256, entry.assetVersionId]),
    right.map((entry) => [entry.id, entry.kind, entry.sha256, entry.assetVersionId]),
  )
}

export async function assertLibraryReadableAfterReload(
  page: Page,
  input: {
    fixture: WebPersonalPackage
    expected: readonly CardEntry[]
    receipt: ReceiptAttrs
    counts: { total: number; videos: number; images: number }
  },
): Promise<void> {
  await waitForLibraryReady(page, input.counts)
  assert.deepEqual(await collectEntries(page), input.expected)
  assert.deepEqual(await receiptOf(page), input.receipt)
  assertSharedVideoShape(await collectEntries(page), input.fixture)
}
