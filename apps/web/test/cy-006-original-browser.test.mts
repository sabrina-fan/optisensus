import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { uploadCyAsset, type UploadedAsset } from './support/editor-web-infra.mts'
import { installOriginalMockApi, type MockPost } from './support/cy-006-original-mock.mts'
import {
  openOriginalWorkspace,
  runRealOriginalFlow,
  waitVideo,
} from './support/cy-006-original-real-flow.mts'
import { createProject } from './support/permissions-web-api.mts'
import {
  startEditApprovalWebServices,
  type EditApprovalWebServices,
} from './support/cy-006-edit-approval-web-services.mts'

type Fixtures = {
  long: UploadedAsset
  short: UploadedAsset
  imported: UploadedAsset
  assetBase: string
  referenceId: string
  snapshot: { snapshotId: string; snapshotDigest: string }
}
const dir = resolve(root, '.cache/qa71')

function clip(seconds: number): Buffer {
  const file = resolve(dir, `clip-${seconds}-${randomUUID()}.mp4`)
  try {
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        `testsrc2=size=320x180:rate=10:duration=${seconds}`,
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=330:sample_rate=44100:duration=${seconds}`,
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-movflags',
        '+faststart',
        file,
      ],
      { timeout: 15000 },
    )
    return readFileSync(file)
  } finally {
    rmSync(file, { force: true })
  }
}

function upload(
  services: EditApprovalWebServices,
  projectId: string,
  seconds: number,
  name: string,
  fileName: string,
) {
  return uploadCyAsset(services.apiBase, services.cookie, services.workspaceId, projectId, {
    bytes: clip(seconds),
    fileName,
    contentType: 'video/mp4',
    name,
    category: 'video',
    purpose: 'source',
  })
}

async function seedFixtures(services: EditApprovalWebServices): Promise<Fixtures> {
  const long = await upload(services, services.projectId, 16, '合成口播', 'speech.mp4')
  const short = await upload(services, services.projectId, 9, '合成短口播', 'speech-short.mp4')
  const snapshotsUrl =
    services.apiBase +
    '/v1/workbench/workspaces/' +
    services.workspaceId +
    '/workbenches/cy/projects/' +
    services.projectId +
    '/animations/snapshots'
  const snapshots = (
    (await (await fetch(snapshotsUrl, { headers: { Cookie: services.cookie } })).json()) as {
      snapshots: Array<{ snapshotId: string; snapshotDigest: string }>
    }
  ).snapshots
  const sourceProject = await createProject(
    services.apiBase,
    services.cookie,
    services.workspaceId,
    'cy',
    '引用来源项目',
  )
  const imported = await upload(services, sourceProject.id, 9, '引用原片', 'imported.mp4')
  const assetBase =
    '/v1/workbench/workspaces/' +
    services.workspaceId +
    '/workbenches/cy/projects/' +
    services.projectId +
    '/assets'
  const attached = await fetch(services.apiBase + assetBase + '/' + imported.assetId + '/references', {
    method: 'POST',
    headers: { Cookie: services.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ versionId: imported.versionId }),
  })
  const attachedText = await attached.text()
  assert.equal(attached.status, 201, attachedText)
  return {
    long,
    short,
    imported,
    assetBase,
    referenceId: (JSON.parse(attachedText) as { reference: { id: string } }).reference.id,
    snapshot: snapshots.at(-1)!,
  }
}

async function openOriginalPage(
  browser: Browser,
  services: EditApprovalWebServices,
  fixtures: Fixtures,
): Promise<{ page: Page; blocked: string[] }> {
  const { page, blocked } = await openOriginalWorkspace(browser, services)
  await expect(page.getByTestId('edit-create-button')).toBeEnabled()
  await expect(page.getByLabel('审批类型')).toBeVisible()
  const referenceOverview = '**/reference-proposals'
  await page.route(referenceOverview, async (route) => {
    const response = await route.fetch()
    const body = (await response.json()) as {
      overview: { proposals: Array<{ proposalId: string; source: unknown }> }
    }
    const proposal = body.overview.proposals.find((item) => item.proposalId === services.proposalId)
    if (proposal)
      proposal.source = {
        kind: 'reference',
        analysisId: 'ana_mock',
        source: {
          assetId: fixtures.imported.assetId,
          versionId: fixtures.imported.versionId,
          objectVersion: 'obj_mock',
          sha256: fixtures.imported.sha256,
          byteSize: 1,
          contentType: 'video/mp4',
          fileName: 'imported.mp4',
          name: '引用原片',
          durationSeconds: '9/1',
        },
        interval: { startSeconds: 0, endSeconds: 3 },
        frames: [],
      }
    await route.fulfill({ response, json: body })
  })
  await page.getByLabel('审批类型').selectOption('original')
  const blockedOption = page
    .locator('[data-testid="edit-original-select"] option')
    .filter({ hasText: '引用原片' })
  await expect(blockedOption).toBeDisabled()
  await expect(blockedOption).toContainText('提案参考片不可选')
  await page.unroute(referenceOverview)
  await page.getByLabel('审批类型').selectOption('card')
  await page.getByLabel('审批类型').selectOption('original')
  await expect(page.getByTestId('edit-original-create')).toBeDisabled()
  return { page, blocked }
}

async function chooseImportedAndRevoke(
  page: Page,
  services: EditApprovalWebServices,
  fixtures: Fixtures,
  video: ReturnType<Page['getByLabel']>,
) {
  const importedOption = page
    .locator('[data-testid="edit-original-select"] option')
    .filter({ hasText: '引用原片' })
  await expect(importedOption).toContainText('项目引用')
  await page
    .getByTestId('edit-original-select')
    .selectOption(fixtures.imported.assetId + ':' + fixtures.imported.versionId)
  await expect(video).toBeVisible()
  await expect.poll(() => video.evaluate((node) => (node as HTMLVideoElement).readyState)).toBeGreaterThan(0)
  const revoked = await fetch(
    services.apiBase +
      fixtures.assetBase +
      '/' +
      fixtures.imported.assetId +
      '/references/' +
      fixtures.referenceId,
    { method: 'DELETE', headers: { Cookie: services.cookie } },
  )
  assert.equal(revoked.status, 200, await revoked.text())
  await page.getByTestId('edit-original-create').click()
  await expect(page.getByTestId('edit-original-preview-error')).toContainText('变更')
}

async function selectAndPlayRange(page: Page, fixtures: Fixtures, video: ReturnType<Page['getByLabel']>) {
  await page
    .getByTestId('edit-original-select')
    .selectOption(fixtures.long.assetId + ':' + fixtures.long.versionId)
  await waitVideo(page)
  const selected = page.getByTestId('edit-original-create')
  await expect(selected).toBeDisabled()
  await page.getByLabel('终点（秒）').fill('9')
  await expect(page.getByTestId('edit-original-range-error')).toContainText('必须选择')
  await page.getByLabel('起点（秒）').fill('2')
  await page.getByLabel('终点（秒）').fill('15')
  await expect(page.getByTestId('edit-original-range-error')).toContainText('8～12')
  await page.getByLabel('终点（秒）').fill('12')
  await expect(selected).toBeEnabled()
  await page.getByTestId('edit-original-play').click()
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).currentTime))
    .toBeGreaterThan(0.1)
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).paused), { timeout: 15000 })
    .toBe(true)
  assert.ok((await video.evaluate((node) => (node as HTMLVideoElement).currentTime)) >= 11)
  await page.getByTestId('edit-create-panel').screenshot({ path: resolve(dir, 'selection.png') })
  const listPattern = '**/assets'
  await page.route(listPattern, async (route) => {
    const response = await route.fetch()
    const body = (await response.json()) as { assets: Array<{ id: string }> }
    body.assets = body.assets.filter((item) => item.id !== fixtures.long.assetId)
    await route.fulfill({ response, json: body })
  })
  await selected.click()
  await expect(page.getByTestId('edit-original-preview-error')).toContainText('变更')
  await page.unroute(listPattern)
}

async function verifyApiFlow(
  page: Page,
  services: EditApprovalWebServices,
  fixtures: Fixtures,
  posts: MockPost[],
) {
  const video = page.getByLabel('原片预览')
  await page
    .getByTestId('edit-original-select')
    .selectOption(fixtures.short.assetId + ':' + fixtures.short.versionId)
  await waitVideo(page)
  await expect(page.getByLabel('起点（秒）')).toHaveCount(0)
  await page.getByTestId('edit-original-create').click()
  await expect.poll(() => posts.length).toBe(1)
  assert.deepEqual(posts[0], {
    kind: 'create',
    body: {
      animationSnapshotId: await page.getByTestId('edit-options-snapshot-select').inputValue(),
      proposalId: services.proposalId,
      original: { version: 1, assetId: fixtures.short.assetId, versionId: fixtures.short.versionId },
    },
  })
  await page
    .getByTestId('edit-original-select')
    .selectOption(fixtures.long.assetId + ':' + fixtures.long.versionId)
  await expect.poll(() => video.evaluate((node) => (node as HTMLVideoElement).readyState)).toBeGreaterThan(0)
  await page.getByLabel('起点（秒）').fill('2')
  await page.getByLabel('终点（秒）').fill('12')
  await page.getByTestId('edit-original-create').click()
  await expect.poll(() => posts.length).toBe(2)
  assert.deepEqual(posts[1]!.body.original, {
    version: 1,
    assetId: fixtures.long.assetId,
    versionId: fixtures.long.versionId,
    range: { startSeconds: 2, endSeconds: 12 },
  })
  await expect(page.getByTestId('edit-original-binding')).toContainText('原片 2.00 秒–12.00 秒')
}

async function approveAndFinish(page: Page, posts: MockPost[], blocked: string[]) {
  await expect(page.getByTestId('edit-detail')).toHaveAttribute('data-stage', 'screenshots')
  await page.locator('[data-testid="edit-select-layout"][data-slot="B"]').click()
  await expect.poll(() => posts.length).toBe(3)
  await expect(page.getByTestId('edit-error')).toHaveCount(0)
  await expect(page.getByTestId('edit-detail')).toHaveAttribute('data-stage', 'sample')
  await page.getByTestId('edit-approve-sample-button').click()
  await expect(page.getByTestId('edit-detail')).toHaveAttribute('data-stage', 'final')
  const finalVideo = page.getByTestId('edit-final-video')
  await expect(finalVideo).toHaveAttribute('src', '/mock-final.mp4')
  await expect
    .poll(() => finalVideo.evaluate((node) => (node as HTMLVideoElement).readyState))
    .toBeGreaterThan(0)
  assert.deepEqual(posts.slice(2), [
    { kind: 'screenshots', body: { stage: 'screenshots', version: 1, slot: 'B' } },
    { kind: 'sample', body: { stage: 'sample', version: 2 } },
  ])
  const text = await page.locator('body').innerText()
  for (const forbidden of ['private/tmp', 'file://', 'http://127.0.0.1', 'https://', '/api/'])
    assert.ok(!text.includes(forbidden))
  await page.screenshot({ path: resolve(dir, 'final.png'), fullPage: true })
  assert.deepEqual(blocked, [])
}

test('CY-006 原片审批：真实播放选段、固定版本、整片与分步审批', { timeout: 280000 }, async () => {
  await mkdir(dir, { recursive: true })
  const services = await startEditApprovalWebServices()
  try {
    const fixtures = await seedFixtures(services)
    const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
    try {
      const { page, blocked } = await openOriginalPage(browser, services, fixtures)
      const importedVideo = page.getByLabel('原片预览')
      await chooseImportedAndRevoke(page, services, fixtures, importedVideo)
      const video = await waitVideo(page)
      await selectAndPlayRange(page, fixtures, video)
      const posts: MockPost[] = []
      await installOriginalMockApi(page, fixtures, posts)
      await verifyApiFlow(page, services, fixtures, posts)
      await approveAndFinish(page, posts, blocked)
      await page.close()
      await runRealOriginalFlow(
        browser,
        services,
        fixtures,
        resolve(root, '.scratch/delivery/evidence/cy-006/11-original-real-final.png'),
      )
    } finally {
      await browser.close()
    }
  } finally {
    await services.close()
  }
})
