import assert from 'node:assert/strict'
import { expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import type { WebServices } from './identity-web-services.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'
import {
  assertLibraryReadableAfterReload,
  assertSharedVideoShape,
  collectEntries,
  importThroughUi,
  openIcWorkbench,
  receiptOf,
  waitForImagesReady,
  waitForLibraryReady,
  type CardEntry,
  type ReceiptAttrs,
} from './personal-assets-web-flow.mts'
import {
  cardById,
  downloadOnClick,
  fetchGrantBytesForEntry,
  parseExportedPackage,
  personalScreenshot,
  saveDownload,
  sha256Of,
  waitForVideosPlayable,
  type WebPersonalPackage,
} from './personal-assets-web-fixtures.mts'

type MainEnv = { services: WebServices; data: WebPermissionData; blocked: string[] }

type MainState = {
  all: CardEntry[]
  receipt: ReceiptAttrs
  firstVideos: CardEntry[]
  versionA: string
}

function groupedVideos(entries: readonly CardEntry[]): Map<string, CardEntry[]> {
  const groups = new Map<string, CardEntry[]>()
  for (const entry of entries.filter((item) => item.kind === 'video')) {
    const key = entry.assetVersionId
    groups.set(key, [...(groups.get(key) ?? []), entry])
  }
  return groups
}

function assertExportedAll(archive: Buffer, fixture: WebPersonalPackage, expectedAssets: number): void {
  const parsed = parseExportedPackage(archive)
  assert.equal(parsed.manifest.assets.length, expectedAssets)
  const videoFiles = parsed.manifest.files.filter((file) => file.mimeType === 'video/webm')
  const imageFiles = parsed.manifest.files.filter((file) => file.mimeType === 'image/png')
  assert.equal(videoFiles.length, 2)
  assert.equal(imageFiles.length, 2)
  for (const file of videoFiles) {
    assert.equal(sha256Of(parsed.files.get(file.path)!), fixture.videoSha)
  }
  for (const file of imageFiles) {
    assert.equal(sha256Of(parsed.files.get(file.path)!), fixture.pngSha)
  }
}

async function importTwice(page: Page, env: MainEnv, fixture: WebPersonalPackage): Promise<MainState> {
  const assetsOrigin = new URL(env.services.assets.url).origin
  await blockExternal(page, env.services.webBase, env.blocked, [assetsOrigin])
  await loginBrowserAccount(page, env.services.webBase, env.data.accounts.ic.email)
  await openIcWorkbench(page, env.services.webBase, env.data.workspaces.ic)
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(0)
  const empty = await receiptOf(page)
  assert.equal(empty.revision, '0')
  assert.equal(empty.entryCount, '0')
  await importThroughUi(page, fixture.archive, 4)
  await waitForLibraryReady(page, { total: 4, videos: 2, images: 1 })
  const firstEntries = await collectEntries(page)
  assert.equal(new Set(firstEntries.map((entry) => entry.id)).size, 4)
  assertSharedVideoShape(firstEntries, fixture)
  const receipt1 = await receiptOf(page)
  await importThroughUi(page, fixture.archive, 8)
  await waitForLibraryReady(page, { total: 8, videos: 4, images: 2 })
  const all = await collectEntries(page)
  const firstIds = new Set(firstEntries.map((entry) => entry.id))
  const secondEntries = all.filter((entry) => !firstIds.has(entry.id))
  assert.equal(new Set(all.map((entry) => entry.id)).size, 8)
  assert.equal(secondEntries.length, 4)
  assertSharedVideoShape(all, fixture)
  const groups = groupedVideos(all)
  assert.equal(groups.size, 2)
  for (const group of groups.values()) assert.equal(group.length, 2)
  const firstVideos = firstEntries.filter((entry) => entry.kind === 'video')
  assert.equal(firstVideos[0]!.assetVersionId, firstVideos[1]!.assetVersionId)
  const versionA = firstVideos[0]!.assetVersionId
  assert.equal(groups.get(versionA)?.length, 2)
  const secondVideos = secondEntries.filter((entry) => entry.kind === 'video')
  assert.ok(secondVideos.every((entry) => entry.assetVersionId !== versionA))
  const receipt = await receiptOf(page)
  assert.equal(receipt.entryCount, '8')
  assert.equal(receipt.revision, '2')
  assert.match(receipt.receiptId, /^prc_/u)
  assert.match(receipt.digest, /^[0-9a-f]{64}$/u)
  assert.notEqual(receipt.digest, receipt1.digest)
  assert.deepEqual(
    env.services.assets.activeHolds(versionA).sort(),
    firstVideos.map((entry) => `personal-entry:${entry.id}`).sort(),
  )
  await personalScreenshot(page, 'import-repeat.png')
  return { all, receipt, firstVideos, versionA }
}

async function verifyReloadSessions(
  browser: Browser,
  page: Page,
  env: MainEnv,
  fixture: WebPersonalPackage,
  state: MainState,
): Promise<void> {
  const assetsOrigin = new URL(env.services.assets.url).origin
  const counts = { total: 8, videos: 4, images: 2 }
  await openIcWorkbench(page, env.services.webBase, env.data.workspaces.ic)
  await assertLibraryReadableAfterReload(page, {
    fixture,
    expected: state.all,
    receipt: state.receipt,
    counts,
  })
  await personalScreenshot(page, 'receipt-refresh.png')
  const bytes = await fetchGrantBytesForEntry(
    env.services,
    env.data.accounts.ic.cookie,
    env.data.workspaces.ic,
    state.firstVideos[0]!.id,
  )
  assert.equal(sha256Of(bytes), fixture.videoSha)
  await loginBrowserAccount(page, env.services.webBase, env.data.accounts.ic.email)
  await openIcWorkbench(page, env.services.webBase, env.data.workspaces.ic)
  await assertLibraryReadableAfterReload(page, {
    fixture,
    expected: state.all,
    receipt: state.receipt,
    counts,
  })
  await personalScreenshot(page, 'relogin.png')
  const device = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  try {
    const devicePage = await device.newPage()
    await blockExternal(devicePage, env.services.webBase, env.blocked, [assetsOrigin])
    await loginBrowserAccount(devicePage, env.services.webBase, env.data.accounts.ic.email)
    await openIcWorkbench(devicePage, env.services.webBase, env.data.workspaces.ic)
    await assertLibraryReadableAfterReload(devicePage, {
      fixture,
      expected: state.all,
      receipt: state.receipt,
      counts,
    })
    await personalScreenshot(devicePage, 'cross-device.png')
  } finally {
    await device.close()
  }
}

async function verifySharedDelete(
  page: Page,
  env: MainEnv,
  fixture: WebPersonalPackage,
  state: MainState,
): Promise<string> {
  const [deleted, sibling] = state.firstVideos
  const deletedId = deleted!.id
  const siblingId = sibling!.id
  await cardById(page, deletedId).getByTestId('personal-asset-delete').click()
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(7, { timeout: 15000 })
  await expect(cardById(page, deletedId)).toHaveCount(0)
  await expect(cardById(page, siblingId)).toBeVisible()
  await waitForVideosPlayable(page, 3)
  await waitForImagesReady(page, 2)
  const afterDelete = await receiptOf(page)
  assert.equal(afterDelete.entryCount, '7')
  assert.ok(Number(afterDelete.revision) > Number(state.receipt.revision))
  const assets = env.services.assets
  assert.equal(assets.isHeld(state.versionA, `personal-entry:${deletedId}`), false)
  assert.equal(assets.isHeld(state.versionA, `personal-entry:${siblingId}`), true)
  assert.deepEqual(assets.activeHolds(state.versionA), [`personal-entry:${siblingId}`])
  assert.equal(assets.version(state.versionA)?.status, 'ready')
  await expect(cardById(page, siblingId).getByTestId('personal-asset-video')).toHaveAttribute(
    'data-version-id',
    state.versionA,
  )
  await expect(cardById(page, siblingId)).toHaveAttribute('data-sha256', fixture.videoSha)
  const grantBytes = await fetchGrantBytesForEntry(
    env.services,
    env.data.accounts.ic.cookie,
    env.data.workspaces.ic,
    siblingId,
  )
  assert.equal(sha256Of(grantBytes), fixture.videoSha)
  await personalScreenshot(page, 'shared-delete-sibling.png')
  return siblingId
}

async function verifyExports(page: Page, fixture: WebPersonalPackage, siblingId: string): Promise<void> {
  const exported = await downloadOnClick(page, async () => {
    await page.getByTestId('personal-export-button').click()
  })
  assert.equal(exported.fileName, '我的素材.zip')
  const zipSha = sha256Of(exported.bytes)
  assertExportedAll(exported.bytes, fixture, 7)
  await expect(page.getByTestId('personal-export-summary')).toHaveAttribute('data-export-sha', zipSha)
  await expect(page.getByTestId('personal-assets-notice')).toContainText('已导出 7 条素材')
  await saveDownload(exported.bytes, 'exported-all.zip')
  await personalScreenshot(page, 'export-digest.png')
  await cardById(page, siblingId).getByTestId('personal-asset-select').check()
  await expect(page.getByTestId('personal-export-button')).toContainText('导出所选（1）')
  const selected = await downloadOnClick(page, async () => {
    await page.getByTestId('personal-export-button').click()
  })
  assert.equal(selected.fileName, '我的素材.zip')
  const parsed = parseExportedPackage(selected.bytes)
  assert.equal(parsed.manifest.assets.length, 1)
  assert.equal(parsed.manifest.files.length, 1)
  assert.equal(sha256Of(parsed.files.get(parsed.manifest.files[0]!.path)!), fixture.videoSha)
  await expect(page.getByTestId('personal-assets-notice')).toContainText('已导出 1 条素材')
  await saveDownload(selected.bytes, 'exported-sibling.zip')
}

export async function runMainScenario(
  page: Page,
  browser: Browser,
  env: MainEnv,
  fixture: WebPersonalPackage,
): Promise<void> {
  const state = await importTwice(page, env, fixture)
  await verifyReloadSessions(browser, page, env, fixture, state)
  const siblingId = await verifySharedDelete(page, env, fixture, state)
  await verifyExports(page, fixture, siblingId)
}
