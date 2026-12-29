import { execFileSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startReferenceWebServices } from './support/cy-005-reference-web-services.mts'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  removeMember,
} from './support/permissions-web-api.mts'
import { ffmpegPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { uploadCyAsset } from './support/editor-web-infra.mts'
import {
  addCookieHeader,
  captureMatrix,
  STAGE,
  verifyProjectNavigationFocus,
} from './ui-cy-frame-state-support.mts'

test.describe.configure({ mode: 'serial' })
test.setTimeout(300000)

async function uploadPlayableReference(services: Awaited<ReturnType<typeof startReferenceWebServices>>) {
  const bytes = execFileSync(
    ffmpegPathForTests(),
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=12',
      '-t',
      '2',
      '-c:v',
      'libvpx-vp9',
      '-f',
      'webm',
      'pipe:1',
    ],
    { timeout: 15000 },
  )
  return uploadCyAsset(services.apiBase, services.cookie, services.workspaceId, services.projectId, {
    bytes,
    name: '状态重构参考片',
    fileName: 'state-reference.webm',
    contentType: 'video/webm',
    category: 'video',
    purpose: 'source',
  })
}

async function verifyReferenceWritePage(
  page: Page,
  services: Awaited<ReturnType<typeof startReferenceWebServices>>,
) {
  const url =
    services.webBase +
    '/workbench/cy/projects/' +
    services.projectId +
    '/reference-proposals?workspaceId=' +
    services.workspaceId
  const clip = await uploadPlayableReference(services)
  await page.goto(url)
  await expect(page.getByTestId('reference-workspace')).toBeVisible()
  const asset = page.getByTestId('reference-vision').getByLabel('参考视频')
  await expect(asset).toBeVisible()
  await asset.selectOption(`${clip.assetId}:${clip.versionId}`)
  const preview = page.getByTestId('reference-vision').locator('video')
  await expect(preview).toHaveCount(1)
  await expect
    .poll(() => preview.evaluate((video: HTMLVideoElement) => video.readyState))
    .toBeGreaterThanOrEqual(2)
  await preview.evaluate((video: HTMLVideoElement) => {
    video.pause()
    video.currentTime = 0
  })
  await verifyProjectNavigationFocus(page)
  await captureMatrix(page, 'reference-proposals')

  const overviewMatcher = (urlValue: URL) =>
    urlValue.origin === services.webBase &&
    urlValue.pathname.startsWith('/api/') &&
    urlValue.pathname.endsWith(`/projects/${services.projectId}/reference-proposals`)
  await page.route(overviewMatcher, (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.reload()
  await expect(page.getByTestId('reference-load-error')).toBeVisible()
  await captureMatrix(page, 'reference-proposals-error', { widths: [820] })
  await page.unroute(overviewMatcher)
}

async function verifyReferenceReadonlyPage(
  page: Page,
  services: Awaited<ReturnType<typeof startReferenceWebServices>>,
) {
  const url =
    services.webBase +
    '/workbench/cy/projects/' +
    services.projectId +
    '/reference-proposals?workspaceId=' +
    services.workspaceId
  const viewerEmail = `reference-state-viewer-${STAGE}@example.test`
  const viewer = await createSessionAccount(services.apiBase, viewerEmail, '状态重构参考片只读成员')
  const invitation = await inviteMember(
    services.apiBase,
    services.cookie,
    services.workspaceId,
    viewerEmail,
    'viewer',
  )
  await acceptInvitation(services.apiBase, viewer.cookie, invitation)
  await addCookieHeader(page, viewer.cookie, services.webBase)
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/reference-proposals')) {
      writes.push(request.method() + ' ' + new URL(request.url()).pathname)
    }
  })
  await page.goto(url)
  await expect(page.getByTestId('reference-workspace')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('reference-readonly-note')).toBeVisible()
  await removeMember(services.apiBase, services.cookie, services.workspaceId, viewer.userId)
  await page.reload()
  await expect(page.getByTestId('reference-denied')).toBeVisible()
  expect(writes).toEqual([])
}

test('修前修后对照：参考片提议正式入口矩阵、异常态、焦点及只读撤权', async ({ page }) => {
  const services = await startReferenceWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, services.webBase, blocked, [
      new URL(services.platform.url).origin,
      new URL(services.apiBase).origin,
    ])
    await addCookieHeader(page, services.cookie, services.webBase)
    await verifyReferenceWritePage(page, services)
    await verifyReferenceReadonlyPage(page, services)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
