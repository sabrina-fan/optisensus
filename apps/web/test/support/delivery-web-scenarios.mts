import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { WebServices } from './identity-web-services.mts'
import {
  clickDownloadAndCapture,
  deliveryScreenshot,
  fetchGrantBytes,
  grantIdFromUrl,
  manifestDigest,
  projectApiPath,
  readJsonDownload,
  sha256Of,
  storageCounts,
  submitDeliveryForm,
  type SyntheticDeliveryFile,
} from './delivery-web-flow.mts'
import { permissionApiRequest, type SessionAccount } from './permissions-web-api.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'
import { openCyDeliveryPanel, openIcCanvasTool, openJmDeliveryPanel } from './panel-navigation.mts'

export type DeliverySpecContext = {
  services: WebServices
  data: WebPermissionData
}

const pngBytes = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const videoBytes = Buffer.from('synthetic-mp4-delivery-payload-001')
const scriptBytes = Buffer.from('1\n00:00:00,000 --> 00:00:01,000\n合成字幕\n')

type WorkbenchCase = {
  workbench: 'ic' | 'cy' | 'jm'
  projectId: string
  date: string
  title: string
  kindsHint: string
  files: SyntheticDeliveryFile[]
}

export function deliveryWorkbenchCases(data: WebPermissionData): WorkbenchCase[] {
  return [
    {
      workbench: 'ic',
      projectId: data.projects.multiIc.id,
      date: '2026-12-22',
      title: '画布作品交付',
      kindsHint: '画布 / 媒体 / 可编辑场景',
      files: [{ name: 'canvas-final.png', mimeType: 'image/png', buffer: pngBytes }],
    },
    {
      workbench: 'cy',
      projectId: data.projects.multiCy.id,
      date: '2026-12-23',
      title: '成片作品交付',
      kindsHint: '成片 / 字幕 / 剪辑工程',
      files: [
        { name: 'final-cut.mp4', mimeType: 'video/mp4', buffer: videoBytes, kind: 'video' },
        { name: 'captions.srt', mimeType: 'text/plain', buffer: scriptBytes, kind: 'subtitle' },
      ],
    },
    {
      workbench: 'jm',
      projectId: data.projects.multiJm.id,
      date: '2026-12-24',
      title: '成片作品交付',
      kindsHint: '分段视频 / 合成成片 / 剪辑草稿',
      files: [
        {
          name: 'merged-final.mp4',
          mimeType: 'video/mp4',
          buffer: Buffer.from('jm-final-output'),
          kind: 'final',
        },
      ],
    },
  ]
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10)
}

export async function verifyWorkbenchArchive(
  { services, data }: DeliverySpecContext,
  page: Page,
  entry: WorkbenchCase,
): Promise<string> {
  const workspaceId = data.workspaces.multi
  if (entry.workbench === 'ic') {
    await openIcCanvasTool(page, services.webBase, workspaceId, '交付归档')
  } else if (entry.workbench === 'cy') {
    await openCyDeliveryPanel(page, services.webBase, workspaceId, entry.projectId)
  } else {
    await openJmDeliveryPanel(page, services.webBase, workspaceId, entry.projectId)
  }
  const panel = page.getByTestId('delivery-panel')
  await expect(panel).toBeVisible()
  await expect(panel).toHaveAttribute('data-workbench', entry.workbench)
  await expect(panel.getByRole('heading', { name: entry.title })).toBeVisible()
  await expect(panel).toContainText(entry.kindsHint)
  await expect(page.getByTestId('delivery-project-select')).toHaveValue(entry.projectId)
  await expect(page.getByTestId('delivery-date-input')).toHaveValue(todayUtc())

  await submitDeliveryForm(page, { date: entry.date, files: entry.files })
  const detail = page.getByTestId('delivery-archive-detail')
  await expect(detail).toBeVisible()
  const archiveId = await detail.getAttribute('data-archive-id')
  assert.ok(archiveId, '归档详情应包含归档标识')
  await expect(page.getByTestId('delivery-notice')).toHaveAttribute('data-tone', 'success')
  await expect(page.getByTestId('delivery-date-heading')).toContainText(entry.date)
  const item = page.locator(`[data-testid="delivery-archive-item"][data-archive-id="${archiveId}"]`)
  await expect(item).toHaveAttribute('data-status', 'complete')
  await expect(page.getByTestId('delivery-archive-count')).toHaveText('1 份归档')

  const manifestSha = await page.getByTestId('delivery-manifest-sha').innerText()
  assert.match(manifestSha, /^[0-9a-f]{64}$/u)
  await expect(page.getByTestId('delivery-manifest-summary')).toContainText(`共 ${entry.files.length} 项`)
  const rows = page.getByTestId('delivery-item')
  await expect(rows).toHaveCount(entry.files.length)
  for (const [index, file] of entry.files.entries()) {
    const row = rows.nth(index)
    await expect(row).toHaveAttribute('data-status', 'uploaded')
    await expect(row.getByTestId('delivery-item-sha')).toHaveAttribute('title', sha256Of(file.buffer))
  }
  const downloaded = await readJsonDownload(page, page.getByTestId('delivery-manifest-download'))
  assert.equal(downloaded.fileName, `${entry.date}-manifest.json`)
  const manifest = downloaded.manifest
  assert.equal(manifest.archiveId, archiveId)
  assert.equal(manifest.workbench, entry.workbench)
  assert.equal(manifest.archiveDate, entry.date)
  assert.equal(manifest.projectId, entry.projectId)
  assert.equal(manifestDigest(manifest), manifestSha)
  const manifestItems = manifest.items as { sha256: string; kind: string }[]
  assert.deepEqual(
    manifestItems.map((item) => item.sha256),
    entry.files.map((file) => sha256Of(file.buffer)),
  )
  await deliveryScreenshot(page, `delivery-${entry.workbench}.png`)
  return archiveId
}

export async function verifyPartialFailureAndRetry(
  { services, data }: DeliverySpecContext,
  page: Page,
): Promise<void> {
  const ws = data.workspaces.ic
  const project = data.projects.ic
  const owner = data.accounts.ic
  await openIcCanvasTool(page, services.webBase, ws, '交付归档')
  const files: SyntheticDeliveryFile[] = [
    { name: 'retry-canvas.png', mimeType: 'image/png', buffer: pngBytes },
    {
      name: 'retry-extra.png',
      mimeType: 'image/png',
      buffer: Buffer.concat([pngBytes, Buffer.from('second-delivery-buffer')]),
    },
  ]
  services.assets.failNext('complete')
  await submitDeliveryForm(page, { date: '2026-12-21', key: 'daily-retry-1', files })
  const detail = page.getByTestId('delivery-archive-detail')
  await expect(detail).toBeVisible()
  const archiveId = await detail.getAttribute('data-archive-id')
  assert.ok(archiveId)
  await expect(page.getByTestId('delivery-manifest-missing')).toBeVisible()
  await expect(page.getByTestId('delivery-retry')).toBeVisible()
  const items = page.getByTestId('delivery-item')
  await expect(items.nth(0)).toHaveAttribute('data-status', 'failed')
  await expect(items.nth(1)).toHaveAttribute('data-status', 'uploaded')

  const beforeRetry = storageCounts(services.assets.requests)
  await page.getByTestId('delivery-retry').click()
  await expect(page.getByTestId('delivery-manifest-sha')).toBeVisible()
  await expect(page.getByTestId('delivery-notice')).toContainText('仅补传 1 个未成功项')
  const afterRetry = storageCounts(services.assets.requests)
  assert.equal(afterRetry.uploads, beforeRetry.uploads + 1)
  assert.equal(afterRetry.completes, beforeRetry.completes + 1)
  assert.equal(afterRetry.holds, beforeRetry.holds + 1)
  assert.equal(afterRetry.readGrants, beforeRetry.readGrants)
  const manifestSha = await page.getByTestId('delivery-manifest-sha').innerText()
  await assertArchiveKeyIdempotent(services, page, { files, archiveId, manifestSha })

  await verifyDownloadRenewal(
    { services },
    {
      page,
      archiveId,
      files,
      manifestSha,
      owner,
      workspaceId: ws,
      projectId: project.id,
    },
  )
}

async function assertArchiveKeyIdempotent(
  services: WebServices,
  page: Page,
  input: { files: SyntheticDeliveryFile[]; archiveId: string; manifestSha: string },
): Promise<void> {
  const before = storageCounts(services.assets.requests)
  await page.getByTestId('delivery-date-input').fill('2026-12-21')
  await page.getByTestId('delivery-key-input').fill('daily-retry-1')
  await page
    .getByTestId('delivery-file-input')
    .setInputFiles(
      input.files.map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: file.buffer })),
    )
  await page.getByTestId('delivery-submit').click()
  await expect(page.getByTestId('delivery-notice')).toContainText('复用同一归档')
  await expect(page.getByTestId('delivery-archive-detail')).toHaveAttribute(
    'data-archive-id',
    input.archiveId,
  )
  await expect(page.getByTestId('delivery-archive-count')).toHaveText('1 份归档')
  assert.equal(await page.getByTestId('delivery-manifest-sha').innerText(), input.manifestSha)
  assert.deepEqual(storageCounts(services.assets.requests), before)
}

type DownloadRenewalContext = {
  page: Page
  archiveId: string
  files: readonly SyntheticDeliveryFile[]
  manifestSha: string
  owner: SessionAccount
  workspaceId: string
  projectId: string
}

type ArchiveDetailBody = {
  manifestSha256: string
  status: string
  items: { versionId: string; id: string }[]
}

async function archiveDetailOf(
  services: WebServices,
  owner: SessionAccount,
  workspaceId: string,
  projectId: string,
  archiveId: string,
): Promise<ArchiveDetailBody> {
  const response = await permissionApiRequest(
    services.apiBase,
    `${projectApiPath(workspaceId, 'ic', projectId)}/deliveries/${archiveId}`,
    { cookie: owner.cookie },
  )
  assert.equal(response.status, 200)
  return response.body.archive as ArchiveDetailBody
}

async function assertGrantExpired(url: string): Promise<void> {
  const response = await fetch(url)
  assert.equal(response.status, 403)
  assert.equal(((await response.json()) as { code: string }).code, 'GRANT_EXPIRED')
}

async function verifyDownloadRenewal(
  { services }: Pick<DeliverySpecContext, 'services'>,
  context: DownloadRenewalContext,
): Promise<void> {
  const { page, archiveId, files, manifestSha, owner, workspaceId, projectId } = context
  const row = page.getByTestId('delivery-item').first()
  const button = row.getByTestId('delivery-download')
  const beforeIssue = storageCounts(services.assets.requests)
  const first = await clickDownloadAndCapture(page, button)
  assert.equal(first.status, 200)
  await expect(page.getByTestId('delivery-notice')).toContainText('已生成授权下载链接')
  await expect(row.getByTestId('delivery-grant-hint')).toContainText('下载授权有效至')
  assert.deepEqual(await fetchGrantBytes(first.url), files[0]!.buffer)
  const afterIssue = storageCounts(services.assets.requests)
  assert.equal(afterIssue.readGrants, beforeIssue.readGrants + 1)

  await page.waitForTimeout(2300)
  await assertGrantExpired(first.url)
  const initialDetail = await archiveDetailOf(services, owner, workspaceId, projectId, archiveId)
  const versionId = initialDetail.items[0]!.versionId
  const holdsBefore = services.assets.activeHolds(versionId)
  const beforeRenew = storageCounts(services.assets.requests)
  const second = await clickDownloadAndCapture(page, button)
  assert.equal(second.status, 200)
  assert.notEqual(grantIdFromUrl(second.url), grantIdFromUrl(first.url))
  await expect(page.getByTestId('delivery-notice')).toContainText('已续签同一归档资产')
  const afterRenew = storageCounts(services.assets.requests)
  assert.equal(afterRenew.readGrants, beforeRenew.readGrants + 1)
  assert.equal(afterRenew.uploads, beforeRenew.uploads)
  assert.equal(afterRenew.completes, beforeRenew.completes)
  assert.equal(afterRenew.holds, beforeRenew.holds)
  assert.deepEqual(await fetchGrantBytes(second.url), files[0]!.buffer)
  const renewedDetail = await archiveDetailOf(services, owner, workspaceId, projectId, archiveId)
  assert.equal(renewedDetail.manifestSha256, manifestSha)
  assert.equal(renewedDetail.status, 'complete')
  assert.equal(renewedDetail.items[0]!.versionId, versionId)
  assert.deepEqual(services.assets.activeHolds(versionId), holdsBefore)
  await assertGrantExpired(first.url)
  await deliveryScreenshot(page, 'delivery-retry-renew.png')
}
