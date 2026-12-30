import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseEditApprovalDetailPayload } from '../lib/edit-approval-parsers.ts'
import { checkMediaGrant } from './business-fields-cy-grants.mts'
import {
  animationsUrl,
  animationTemplateSnapshot,
  createExternalTemplate,
} from './support/animation-web-services.mts'
import { openReference } from './support/cy-005-reference-page.mts'
import {
  startReferenceWebServices,
  type ReferenceWebServices,
} from './support/cy-005-reference-web-services.mts'
import { startEditApprovalWebServices } from './support/cy-006-edit-approval-web-services.mts'
import { uploadCyAsset } from './support/editor-web-infra.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'

const thumbnail = () => readFile(new URL('../public/ic-013/fixtures/project/rounded.png', import.meta.url))
type ApprovalServices = Awaited<ReturnType<typeof startEditApprovalWebServices>>
type ByTestId = (id: string) => ReturnType<Page['getByTestId']>
type OpenPage = (name: string) => ReturnType<Page['goto']>

function watchPreviewGrants(page: Page, s: ApprovalServices): Promise<unknown>[] {
  const grants: Promise<unknown>[] = []
  page.on('response', (r) => {
    const url = new URL(r.url())
    if (
      url.origin === s.webBase &&
      url.pathname.endsWith('/read-grants') &&
      r.request().method() === 'POST'
    ) {
      const request: unknown = r.request().postDataJSON()
      grants.push(r.json().then((body: unknown) => ({ request, body })))
    }
  })
  return grants
}

async function verifyEditMedia(
  page: Page,
  s: ApprovalServices,
  by: ByTestId,
  open: OpenPage,
  grants: Promise<unknown>[],
) {
  const digest = createHash('sha256')
    .update(await thumbnail())
    .digest('hex')
  await open('edit-approvals')
  await by('edit-options-snapshot-select').selectOption(s.snapshotId)
  const source = page.getByAltText('样片素材 · rounded.png')
  await checkMediaGrant(source, s.platform, digest)
  const sourceUrl = await source.getAttribute('src')
  await by('edit-create-button').click()
  const layouts = by('edit-layout-preview').locator('img')
  await expect(layouts).toHaveCount(3)
  const src = await layouts.first().getAttribute('src')
  expect(src).not.toBe(sourceUrl)
  const issued = await Promise.all(grants)
  for (const url of [sourceUrl, src]) {
    expect(issued).toContainEqual(
      expect.objectContaining({
        request: { purpose: 'preview' },
        body: expect.objectContaining({ grant: expect.objectContaining({ url }) }),
      }),
    )
  }
  for (const image of await layouts.all()) await expect(image).toHaveAttribute('src', src!)
  await checkMediaGrant(layouts.first(), s.platform, digest)
  await by('edit-select-layout').nth(1).click()
}

async function verifyPlaybackMedia(page: Page, s: ApprovalServices, by: ByTestId, open: OpenPage) {
  async function checkVideo(id: string) {
    const video = by(id + '-video')
    await expect(video).toHaveAttribute('data-output-sha256', /^[a-f0-9]{64}$/u, { timeout: 60000 })
    await checkMediaGrant(video, s.platform, await video.getAttribute('data-output-sha256'))
  }
  await checkVideo('edit-sample')
  await by('edit-approve-sample-button').click()
  await checkVideo('edit-final')
  await open('animation')
  await by('animation-snapshot-item').first().click()
  for (const mode of ['preview', 'final']) {
    await by('animation-' + mode + '-button').click()
    await checkVideo('animation-' + mode)
  }
  await expect(by('animation-consistency')).toHaveAttribute('data-ok', 'true')
}

async function seedSnapshot(s: ReferenceWebServices) {
  const asset = await uploadCyAsset(s.apiBase, s.cookie, s.workspaceId, s.projectId, {
    bytes: await thumbnail(),
    fileName: 'card.png',
    name: '合成卡片',
    contentType: 'image/png',
    category: 'image',
    purpose: 'reference',
  })
  const template = await createExternalTemplate(s, {
    name: '帧审批',
    snapshot: animationTemplateSnapshot('帧审批'),
  })
  const result = await fetch(animationsUrl(s, s.projectId, '/snapshots'), {
    method: 'POST',
    headers: { cookie: s.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({
      template,
      asset: { assetId: asset.assetId, versionId: asset.versionId },
      output: { width: 160, height: 90, fps: 2, frames: 20 },
    }),
  })
  expect(result.status).toBe(201)
}

test('CY-005/006 同一关键帧在分析和审批分别授权，撤销旧链接不影响新授权', async ({ page }) => {
  const s = await startReferenceWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platform.url])
    await seedSnapshot(s)
    await openReference(page, s)
    const by = (id: string) => page.getByTestId(id)
    await by('reference-asset-select').selectOption(s.videoA.assetId + ':' + s.videoA.versionId)
    await by('reference-end-seconds').fill('2.5')
    await by('reference-analyze-proposal').click()
    await expect(by('reference-frame')).toHaveCount(5, { timeout: 30000 })
    const frame = by('reference-frame').first()
    const version = await frame.getAttribute('data-version-id')
    expect(version).toBeTruthy()
    await expect(frame).toHaveAttribute('data-sha256', s.frameShaA)
    await checkMediaGrant(frame.getByTestId('reference-frame-image'), s.platform, s.frameShaA)
    await by('reference-generate-proposal').click()
    await expect(by('reference-proposal-source')).toHaveAttribute('data-frame-count', '5', { timeout: 30000 })
    await by('reference-activate').click()
    await by('reference-to-sample').click()
    const created = page.waitForResponse((r) => r.url().endsWith('/edits') && r.request().method() === 'POST')
    await by('edit-create-button').click()
    const approval = parseEditApprovalDetailPayload(await (await created).json())
    const first = approval?.referenceFrames.find((item) => item.index === 0)
    expect(first).toMatchObject({ versionId: version, sha256: s.frameShaA })
    const candidate = by('edit-candidate').first()
    await expect(candidate).toHaveAttribute('data-index', '0')
    await expect(candidate.getByTestId('edit-frame-image')).toHaveAttribute('src', first!.playback!.url)
    await checkMediaGrant(candidate.getByTestId('edit-frame-image'), s.platform, s.frameShaA)
    await by('edit-candidates-panel').screenshot({ path: '../../.cache/business-fields-cy-frames.png' })
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('CY-003/006 排版原图、审批样片和成片、动画预览和正式片逐项验内容与撤权', async ({ page }) => {
  const s = await startEditApprovalWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platform.url])
    await login(page, s.webBase, s.cookie)
    const open: OpenPage = (name) =>
      page.goto(
        s.webBase + '/workbench/cy/projects/' + s.projectId + '/' + name + '?workspaceId=' + s.workspaceId,
      )
    const by: ByTestId = (id) => page.getByTestId(id)
    const grants = watchPreviewGrants(page, s)
    await verifyEditMedia(page, s, by, open, grants)
    await verifyPlaybackMedia(page, s, by, open)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
