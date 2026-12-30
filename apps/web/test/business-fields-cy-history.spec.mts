import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { parseProjectHistoryAccessPayload } from '../lib/project-history-parsers.ts'
import type { ProjectHistoryAccess } from '../lib/project-history-types.ts'
import { startEditApprovalWebServices } from './support/cy-006-edit-approval-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'

type HistoryServices = Awaited<ReturnType<typeof startEditApprovalWebServices>>
type ByTestId = (id: string) => ReturnType<Page['getByTestId']>

function historyBase(s: HistoryServices): string {
  return '/api/workbench/workspaces/' + s.workspaceId + '/workbenches/cy/projects/' + s.projectId + '/history'
}

async function prepareHistory(page: Page, s: HistoryServices) {
  await login(page, s.webBase, s.cookie)
  const open = (name: string) =>
    page.goto(
      s.webBase + '/workbench/cy/projects/' + s.projectId + '/' + name + '?workspaceId=' + s.workspaceId,
    )
  const by: ByTestId = (id) => page.getByTestId(id)
  await open('edit-approvals')
  await by('edit-options-snapshot-select').selectOption(s.snapshotId)
  await by('edit-create-button').click()
  await by('edit-select-layout').last().click()
  await by('edit-approve-sample-button').click({ timeout: 60000 })
  const final = by('edit-final-video')
  await expect(final).toHaveAttribute('data-output-sha256', /^[a-f0-9]{64}$/u, { timeout: 60000 })
  const digest = await final.getAttribute('data-output-sha256')
  await open('history')
  const entry = by('history-entry')
  await expect(entry).toHaveAttribute('data-version-no', '1')
  const historyId = await entry.getAttribute('data-history-id')
  await by('history-select-entry').click()
  return { entry, by, historyId, digest }
}

async function grantAccess(
  page: Page,
  s: HistoryServices,
  by: ByTestId,
  target: { historyId: string | null; digest: string | null },
  purpose: 'preview' | 'download',
): Promise<ProjectHistoryAccess> {
  const base = historyBase(s)
  const issue = s.webBase + base + '/' + target.historyId + '/access'
  const response = page.waitForResponse((r) => r.url() === issue && r.request().method() === 'POST')
  await by('history-create-' + purpose).click()
  const result = await response
  expect(result.request().postDataJSON()).toEqual({ purpose })
  const access = parseProjectHistoryAccessPayload(await result.json())
  expect(access).toMatchObject({
    historyId: target.historyId,
    versionNo: 1,
    purpose,
    outputSha256: target.digest,
    method: 'GET',
  })
  if (!access) throw new Error('缺少历史授权')
  expect(access.url).toBe(base + '/access/' + access.grantId)
  return access
}

async function verifyPopupPreview(
  context: BrowserContext,
  page: Page,
  s: HistoryServices,
  by: ByTestId,
  preview: ProjectHistoryAccess,
) {
  const digest = preview.outputSha256
  const popup = context.waitForEvent('page')
  const navigation = context.waitForEvent(
    'response',
    (r) => r.url() === s.webBase + preview.url && r.request().isNavigationRequest(),
  )
  await by('history-preview-link').click()
  const response = await navigation
  expect(response.request().method()).toBe('GET')
  expect(response.headers()['content-type']).toBe('video/mp4')
  expect(response.headers()['x-content-sha256']).toBe(digest)
  const tab = await popup
  const video = tab.locator('video')
  await expect
    .poll(() => video.evaluate((node: HTMLVideoElement) => node.readyState))
    .toBeGreaterThanOrEqual(2)
  await video.evaluate((node: HTMLVideoElement) => {
    node.muted = true
    return node.play()
  })
  await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.currentTime)).toBeGreaterThan(0.05)
  await tab.close()
}

async function verifyDownload(
  page: Page,
  s: HistoryServices,
  by: ByTestId,
  access: ProjectHistoryAccess,
  digest: string,
) {
  const downloading = page.waitForEvent('download')
  await by('history-download-link').click()
  const download = await downloading
  expect(download.url()).toBe(s.webBase + access.url)
  const bytes = await readFile(await download.path())
  expect(bytes.length).toBe(access.outputBytes)
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(digest)
}

test('CY-008 同一版本预览复用授权，新窗口可播放，独立下载与成片逐字节摘要一致', async ({ page, context }) => {
  const s = await startEditApprovalWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platform.url, s.apiBase])
    const { entry, by, historyId, digest } = await prepareHistory(page, s)
    const issue = s.webBase + historyBase(s) + '/' + historyId + '/access'
    const writes: string[] = []
    context.on('request', (request) => {
      if (request.method() === 'POST') writes.push(request.url())
    })
    const preview = await grantAccess(page, s, by, { historyId, digest }, 'preview')
    await expect(by('history-preview-video')).toHaveAttribute('src', preview.url)
    await expect(by('history-preview-link')).toHaveAttribute('href', preview.url)
    await verifyPopupPreview(context, page, s, by, preview)
    const access = await grantAccess(page, s, by, { historyId, digest }, 'download')
    expect(access.grantId).not.toBe(preview.grantId)
    await expect(by('history-download-link')).toHaveAttribute('href', access.url)
    await verifyDownload(page, s, by, access, digest!)
    expect(writes).toEqual([issue, issue])
    expect(blocked).toEqual([])
    await entry.screenshot({ path: '../../.cache/business-fields-cy-history.png' })
  } finally {
    await s.close()
  }
})
