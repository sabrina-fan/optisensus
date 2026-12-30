import { expect, test, type Page } from '@playwright/test'
import { syntheticVideo } from '../../api/test/support/jm-008-reference-http-media.mts'
import type { ReadyPreview } from '../lib/preview-model.ts'
import { checkMediaGrant } from './business-fields-cy-grants.mts'
import { initializeRevisionZero, openEditor, waitReadyPreview } from './support/cy-001-editor-flow.mts'
import { openReference } from './support/cy-005-reference-page.mts'
import { startReferenceWebServices } from './support/cy-005-reference-web-services.mts'
import { uploadCyAsset } from './support/editor-web-infra.mts'
import { startEditorWebServices } from './support/editor-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'

type EditorServices = Awaited<ReturnType<typeof startEditorWebServices>>
type AssetRef = { assetId: string; versionId: string }
type Deferred = { promise: Promise<void>; resolve: () => void }

function createDeferred(): Deferred {
  let unlock = () => {}
  const promise = new Promise<void>((resolve) => {
    unlock = resolve
  })
  return { promise, resolve: () => unlock() }
}

function assetVersionUrl(base: string, asset: AssetRef): string {
  return base + '/assets/' + asset.assetId + '/versions/' + asset.versionId
}

function trackEditorWrites(page: Page, base: string): string[] {
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().startsWith(base + '/')) writes.push(r.url())
  })
  return writes
}

async function preparePictures(
  page: Page,
  s: EditorServices,
  clip: AssetRef & { sha256: string },
  release: Deferred,
) {
  const source = { assetId: s.sourceAssetId, versionId: s.sourceVersionId }
  const image = { assetId: s.imageAssetId, versionId: s.imageVersionId }
  const checkSource = watchGrants(page, source)
  const checkImage = watchGrants(page, image)
  const checkClip = watchGrants(page, clip)
  const base =
    s.webBase + '/api/workbench/workspaces/' + s.workspaceId + '/workbenches/cy/projects/' + s.projectId
  const version = (asset: AssetRef) => assetVersionUrl(base, asset)
  const proxy = version(source) + '/preview'
  const writes = trackEditorWrites(page, base)
  await openEditor(page, s)
  const initial = page.getByTestId('editor-setup-panel').locator('video')
  await checkMediaGrant(initial, s.platform, s.sourceSha256)
  const oldUrl = await initial.getAttribute('src')
  await checkSource(oldUrl)
  await page.route(proxy, async (route) => {
    await release.promise
    await route.continue()
  })
  const response = page.waitForResponse((r) => r.url() === proxy && r.request().method() === 'POST')
  await initializeRevisionZero(page)
  const button = (name: string) => page.getByRole('button', { name: '插入 ' + name, exact: true })
  const original = button('源口播视频')
  await expect(original).toBeVisible()
  await expect(original).toContainText('正在载入')
  await expect(original.locator('video')).toHaveCount(0)
  const thumbnail = button('首秒替换图').locator('img')
  await button('首秒替换图').scrollIntoViewIfNeeded()
  await checkMediaGrant(thumbnail, s.platform, s.imageSha256)
  await checkImage(await thumbnail.getAttribute('src'))
  await button('合成蓝幕').scrollIntoViewIfNeeded()
  const alternate = button('合成蓝幕').locator('video')
  await checkMediaGrant(alternate, s.platform, clip.sha256)
  await checkClip(await alternate.getAttribute('src'))
  expect(writes.filter((url) => url === version(source) + '/read-grants')).toHaveLength(1)
  return { source, base, version, proxy, writes, oldUrl, response }
}

async function finishPictures(
  page: Page,
  s: EditorServices,
  pictures: Awaited<ReturnType<typeof preparePictures>>,
  release: Deferred,
) {
  release.resolve()
  const { preview } = (await (await pictures.response).json()) as { preview: ReadyPreview }
  expect(preview).toMatchObject({
    state: 'ready',
    assetId: pictures.source.assetId,
    sourceVersionId: pictures.source.versionId,
    playback: { method: 'GET' },
  })
  expect(preview.playback.url).not.toBe(pictures.oldUrl)
  await waitReadyPreview(page)
  await expect(page.getByTestId('editor-preview-video')).toHaveAttribute('src', preview.playback.url)
  const reused = page.getByRole('button', { name: '插入 源口播视频', exact: true }).locator('video')
  await expect(reused).toHaveAttribute('src', preview.playback.url)
  await checkMediaGrant(reused, s.platform, preview.proxy.sha256)
  await page
    .getByRole('region', { name: '工程素材' })
    .screenshot({ path: '../../.cache/business-fields-cy-pictures.png' })
}

async function upload(
  s: { apiBase: string; cookie: string; workspaceId: string; projectId: string },
  purpose: string,
) {
  return uploadCyAsset(s.apiBase, s.cookie, s.workspaceId, s.projectId, {
    bytes: syntheticVideo({ width: 320, height: 180, seconds: 4, color: 'blue' }),
    fileName: 'alternate.mp4',
    contentType: 'video/mp4',
    name: '合成蓝幕',
    category: 'video',
    purpose,
  })
}

function watchGrants(page: Page, clip: { assetId: string; versionId: string }) {
  const issued: Promise<unknown>[] = []
  const path = '/assets/' + clip.assetId + '/versions/' + clip.versionId + '/read-grants'
  page.on('response', (r) => {
    if (!r.url().endsWith(path) || r.request().method() !== 'POST') return
    const request: unknown = r.request().postDataJSON()
    issued.push(r.json().then((body: unknown) => ({ request, body })))
  })
  return async (url: string | null) => {
    expect(await Promise.all(issued)).toContainEqual({
      request: { purpose: 'preview' },
      body: expect.objectContaining({ grant: expect.objectContaining({ url }) }),
    })
  }
}

test('CY-001 素材缩略图按版本签发，源视频等待并复用代理播放授权', async ({ page }) => {
  const s = await startEditorWebServices()
  const release = createDeferred()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platform.url])
    const clip = await upload(s, 'reference')
    const pictures = await preparePictures(page, s, clip, release)
    await finishPictures(page, s, pictures, release)
    expect(pictures.writes.sort()).toEqual(
      [
        pictures.base + '/editor/init',
        pictures.proxy,
        ...[
          { assetId: s.sourceAssetId, versionId: s.sourceVersionId },
          { assetId: s.imageAssetId, versionId: s.imageVersionId },
          clip,
        ].map((asset) => pictures.version(asset) + '/read-grants'),
      ].sort(),
    )
    expect(blocked).toEqual([])
  } finally {
    release.resolve()
    await s.close()
  }
})

test('CY-001 首秒从图片改为视频，保存后预览读取新素材版本', async ({ page }) => {
  const s = await startEditorWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platform.url])
    const clip = await upload(s, 'reference')
    const assertIssued = watchGrants(page, clip)
    await openEditor(page, s)
    await initializeRevisionZero(page)
    await waitReadyPreview(page)
    const by = (id: string) => page.getByTestId('editor-' + id)
    await by('add-replacement').click()
    const select = by('replacement-asset')
    await select.selectOption(s.imageAssetId)
    await select.selectOption(clip.assetId, { timeout: 5000 })
    await by('replacement-from').fill('0')
    await by('replacement-to').fill('30')
    await by('save').click()
    await expect(by('current-revision')).toHaveAttribute('data-revision', '1')
    await expect(by('preview-overlay')).toHaveAttribute('data-asset-id', clip.assetId)
    await expect(by('preview-replacement-image')).toHaveCount(0)
    await checkMediaGrant(by('preview-replacement-video'), s.platform, clip.sha256)
    await assertIssued(await by('preview-replacement-video').getAttribute('src'))
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('CY-005 监视器读取所选参考片版本，失效授权不可重读', async ({ page }) => {
  const s = await startReferenceWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platform.url])
    const clip = await upload(s, 'source')
    const assertIssued = watchGrants(page, clip)
    await openReference(page, s)
    await page
      .getByTestId('reference-vision')
      .getByLabel('参考视频')
      .selectOption(clip.assetId + ':' + clip.versionId, { timeout: 5000 })
    const player = page.locator('video[aria-label="合成蓝幕"]')
    await expect(player).toBeVisible({ timeout: 5000 })
    await checkMediaGrant(player, s.platform, clip.sha256)
    await assertIssued(await player.getAttribute('src'))
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
