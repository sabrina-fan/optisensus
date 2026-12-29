import { downloadExportItem } from './support/editor-delivery-web-verify.mts'
import { rm } from 'node:fs/promises'
import { createCy002Fixtures } from './support/cy-002-library-scenarios.mts'
import { waitForCompare, waitForPrepare, waitForUpload } from './support/cy-002-library-web-flow.mts'
import { expect, test, type Page } from '@playwright/test'
import { bundleFixture, bundleItem } from '../../api/test/support/bundle-fixtures.mts'
import {
  syntheticExternalAudio,
  syntheticNarratedVideo,
} from '../../api/test/support/sound-http-fixtures.mts'
import { ffmpegPathForTests, ffprobePathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { initializeRevisionZero, waitReadyPreview } from './support/cy-001-editor-flow.mts'
import {
  startEditorRuntime,
  closeParts,
  uploadCyAsset,
  configureFixtures,
  generateProxyBytes,
} from './support/editor-web-infra.mts'
import {
  createSessionAccount,
  createWorkspace,
  createProject,
  grantEntitlement,
  permissionApiRequest,
  revokeEntitlement,
} from './support/permissions-web-api.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'

type Files = ReturnType<typeof bundleFixture>
type Runtime = Awaited<ReturnType<typeof startEditorRuntime>>
function sounds(files: Files) {
  const media = files.asset(syntheticExternalAudio(), 'audio', 'shared', 'audio/wav')
  const items = ['tap', 'swipe'].map((kind) => ({
    ...bundleItem('library.' + kind + '.wav', [media]),
    kind: 'cy-sound',
    title: '测试' + kind,
    payload: {
      kind,
      library: 'library',
      role: 'effect',
      license: 'CC0-1.0',
      author: 'QA',
      source: 'https://opengameart.org/content/' + kind,
    },
  }))
  const guide = {
    ...bundleItem('selection-guide'),
    kind: 'cy-guide',
    payload: { categories: ['翻书', '内页'], note: '翻书与内页按书归组' },
  }
  return files.release([...items, guide], 1, undefined, 'cy')
}
async function publish(base: string, release: string) {
  const post = (path: string, body: object) =>
    permissionApiRequest(base, '/v1/admin/bundles/' + path, { method: 'POST', admin: true, body })
  const pre = await post('preflight', { release })
  expect(pre.status, JSON.stringify(pre.body).slice(0, 320)).toBe(200)
  expect(pre.body.counts).toMatchObject({ shared: 3, failed: 0 })
  expect((await post('publish', { release, digest: pre.body.digest, targetUserId: null })).status).toBe(201)
}
async function open(page: Page, runtime: Runtime) {
  const base = runtime.api.base
  const email = 'cy-sound-check@example.test'
  const { cookie } = await createSessionAccount(base, email, '声音编排')
  const workspace = await createWorkspace(base, email, '试听室')
  await grantEntitlement(base, cookie, workspace, 'cy')
  const { id } = await createProject(base, cookie, workspace, 'cy', '午后的书桌')
  const video = await uploadCyAsset(base, cookie, workspace, id, {
    bytes: syntheticNarratedVideo(),
    fileName: 'narration.mp4',
    contentType: 'video/mp4',
    name: '合成口播',
    category: 'video',
    purpose: 'source',
  })
  configureFixtures(runtime.simulator, video.versionId, await generateProxyBytes())
  await login(page, runtime.web.base, cookie)
  await page.goto(runtime.web.base + '/workbench/cy/projects/' + id + '/editor?workspaceId=' + workspace)
  await page.getByTestId('editor-source-select').selectOption(video.assetId)
  await initializeRevisionZero(page)
  await expect(page.getByTestId('editor-sound-action').first()).toBeVisible()
  return { cookie, workspace, id }
}
async function shots(page: Page, name: string) {
  const panel =
    name === 'timeline'
      ? page.getByRole('region', { name: '工程时间轴' })
      : page.getByTestId(name === 'selection' ? 'selection-panel' : 'editor-sound-panel')
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 856 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await panel.evaluate((el) =>
        window.scrollBy({ top: el.getBoundingClientRect().top - 65, behavior: 'instant' }),
      )
      await page.screenshot({
        path: '../../.cache/ux-cy-sound-pick/' + name + '-' + colorScheme + '-' + width + '.png',
        animations: 'disabled',
      })
      expect.soft(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    }
  }
}
async function apply(page: Page) {
  const by = (id: string) => page.getByTestId('editor-sound-' + id)
  const match = page.getByRole('button', { name: '自动匹配动作音效', exact: true })
  await shots(page, 'editor')
  await expect(match).toBeVisible({ timeout: 1800 })
  await by('profile').selectOption('off')
  await expect(match).toBeDisabled()
  await by('profile').selectOption('soft')
  const mute = by('shot-toggle').first()
  await mute.check()
  await match.click()
  await expect(page.getByTestId('sound-picker-status')).toContainText('保留内置')
  await expect(by('external-item')).toHaveCount(0)
  await mute.uncheck()
  await match.press('Enter')
  await expect(by('external-item')).toHaveCount(1, { timeout: 12000 })
  const first = by('external-item').first()
  await expect(first).toHaveAttribute('data-file-name', 'library.tap.wav-v1.wav')
  const version = await first.getAttribute('data-version-id')
  await by('external-item-author').fill('QA 保留')
  await page.route('**/bundles/*/media/audio', (route) => route.fulfill({ status: 403 }))
  await by('profile').selectOption('natural')
  await match.click()
  await expect(page.getByTestId('sound-picker-status')).toContainText('未更改')
  await expect(by('external-item')).toHaveCount(1)
  await page.unroute('**/bundles/*/media/audio')
  await match.click()
  await expect(by('external-item')).toHaveCount(2, { timeout: 12000 })
  await expect(first).toHaveAttribute('data-version-id', version!)
  await expect(by('external-item-author').first()).toHaveValue('QA 保留')
  await expect(by('panel')).toHaveAttribute('data-current-revision', '')
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/bundles') || r.method() === 'POST') requests.push(r.url())
  })
  await shots(page, 'matched')
  expect(requests).toEqual([])
  await expect(by('external-item-author').first()).toHaveValue('QA 保留')
  await expect(by('profile')).toHaveValue('natural')
  await by('save').click()
  await expect(by('panel')).toHaveAttribute('data-current-revision', '1')
  await page.reload()
  await expect(by('external-item')).toHaveCount(2)
  await expect(first).toHaveAttribute('data-version-id', version!)
  await expect(by('external-item-author').first()).toHaveValue('QA 保留')
}
test.use({ hasTouch: true })
test('CY-014 仅匹配启用的空位，保存重开、撤权和本项目选镜', async ({ page }) => {
  const files = bundleFixture()
  const runtime = await startEditorRuntime({
    partSizeBytes: 1024 * 1024,
    batchLabel: 'cysoundpick',
    extraEnv: {
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
      OPTISENSUS_BUNDLE_ROOT: files.root,
    },
  })
  try {
    const blocked: string[] = []
    await blockExternal(
      page,
      runtime.web.base,
      blocked,
      [runtime.platform.url, runtime.gateway.url, runtime.simulator.url].map((u) => new URL(u).origin),
    )
    page.setDefaultTimeout(12000)
    await publish(runtime.api.base, sounds(files))
    const user = await open(page, runtime)
    await timeline(page)
    await apply(page)
    const link = page.getByRole('link', { name: '素材库选镜' })
    await expect(link).toHaveAttribute(
      'href',
      '/workbench/cy/projects/' + user.id + '/library?workspaceId=' + user.workspace + '#auto-select',
    )
    await exerciseLibrary(page)
    await savedExport(page, runtime)
    await restore(page)
    await page.getByTestId('editor-sound-external-remove').last().click()
    await revokeEntitlement(runtime.api.base, user.cookie, user.workspace, 'cy')
    await page.getByRole('button', { name: '自动匹配动作音效', exact: true }).click()
    await expect(page.getByTestId('sound-picker-status')).toContainText('未更改')
    await expect(page.getByTestId('editor-sound-external-item')).toHaveCount(1)
    expect(blocked).toEqual([])
  } finally {
    await closeParts(runtime)
    files.close()
  }
})

async function restore(page: Page) {
  const by = (id: string) => page.getByTestId('editor-sound-' + id)
  const first = by('external-item').first()
  const version = await first.getAttribute('data-version-id')
  await by('shot-toggle').first().check()
  await by('profile').selectOption('soft')
  await page.getByRole('button', { name: '还原全部音效' }).press('Enter', { timeout: 2500 })
  await expect(by('external-item')).toHaveCount(0)
  await expect(by('shot-toggle').first()).not.toBeChecked()
  await expect(by('profile')).toHaveValue('natural')
  await page.getByRole('button', { name: '撤销还原' }).click()
  await expect(first).toHaveAttribute('data-version-id', version!)
  await expect(by('profile')).toHaveValue('soft')
  await expect(by('shot-toggle').first()).toBeChecked()
  await by('shot-toggle').first().uncheck()
  await by('profile').selectOption('natural')
  await expect(by('panel')).toHaveAttribute('data-current-revision', '1')
}

async function exerciseLibrary(page: Page) {
  const pick = page.getByRole('link', { name: '素材库选镜' })
  const opened = page.context().waitForEvent('page')
  await pick.click()
  const library = await opened
  const fixture = await createCy002Fixtures()
  try {
    const field = (id: string) => library.getByTestId(id)
    await expect(field('selection-panel')).toBeInViewport()
    const guide = field('cy-guide')
    await guide.getByText('选镜分类说明', { exact: true }).click({ timeout: 2500 })
    await expect(guide).toContainText('翻书')
    await field('upload-book-id').fill(fixture.singleBook)
    await waitForCompare(library, () => field('library-file-input').setInputFiles(fixture.singleFile))
    await field('compare-category').selectOption('flip')
    await waitForUpload(library)
    const search = library.getByRole('searchbox', { name: '搜索素材或文件名' })
    await search.fill('不存在')
    await expect(field('library-items-empty')).toBeVisible()
    await search.fill('单页')
    await search.press('Enter')
    await expect(field('library-item')).toHaveCount(1)
    await field('library-item').getByRole('button', { name: '填入选镜条件' }).click()
    await expect(field('selection-book-id')).toHaveValue(fixture.singleBook)
    await waitForPrepare(library)
    await expect(field('job-card')).toHaveCount(1)
    await shots(library, 'selection')
    await field('job-cancel').click()
    await expect(field('job-card')).toHaveAttribute('data-status', 'cancelled')
  } finally {
    await library.close()
    await rm(fixture.root, { recursive: true, force: true })
  }
  await expect(page.getByTestId('editor-sound-external-item')).toHaveCount(2)
}

async function timeline(page: Page) {
  await waitReadyPreview(page)
  const head = page.getByRole('slider', { name: '工程播放头' })
  const video = page.getByTestId('editor-preview-video')
  const marks = page.getByRole('button', { name: /^定位音效/ })
  const shot = page.getByTestId('editor-sound-shot')
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') writes.push(request.url())
  })
  await shots(page, 'timeline')
  await expect(marks).toHaveCount(4)
  await marks.nth(2).press('Enter')
  await expect(head).toHaveValue('36')
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeCloseTo(1.2, 3)
  await expect(shot.last()).toHaveAttribute('aria-current', 'true')
  await shots(page, 'timeline')
  await expect(marks.nth(2)).toHaveAttribute('aria-current', 'true')
  await page.setViewportSize({ width: 390, height: 844 })
  const switches = page.getByTestId('editor-sound-shot-toggle')
  const positions = () =>
    switches.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().left))
  const initial = await positions()
  await marks.first().tap()
  await expect(head).toHaveValue('6')
  await expect(shot.first()).toHaveAttribute('aria-current', 'true')
  const mute = switches.first()
  expect.soft(await positions()).toEqual(initial)
  expect
    .soft(await mute.evaluate((item) => item.closest('label')?.getBoundingClientRect().height))
    .toBeGreaterThanOrEqual(40)
  await mute.check()
  await expect(marks.first()).toHaveAccessibleName(/已关闭/)
  await mute.uncheck()
  await expect(marks.first()).not.toHaveAccessibleName(/已关闭/)
  await page
    .getByTestId('editor-sound-action')
    .last()
    .getByRole('button', { name: /定位/ })
    .press('Space')
  await expect(head).toHaveValue('48')
  await expect(marks.last()).toHaveAttribute('aria-current', 'true')
  await head.press('ArrowLeft')
  await expect(head).toHaveValue('47')
  await expect(marks.last()).not.toHaveAttribute('aria-current', 'true')
  expect(writes).toEqual([])
}

async function savedExport(page: Page, runtime: Runtime) {
  await page.setViewportSize({ width: 1440, height: 900 })
  const draft = page.getByTestId('editor-draft-subtitle-text').first()
  await draft.fill('未保存的字幕')
  await page.getByRole('link', { name: '成片与工程导出' }).press('Enter')
  await expect(page.getByTestId('editor-export-target')).toContainText('当前查看修订 0')
  runtime.platform.failNext('writeComplete')
  await page.getByTestId('editor-export-create').click()
  const record = page.getByTestId('editor-export-record')
  await expect(record).toHaveAttribute('data-revision', '0', { timeout: 30000 })
  const failed = record.locator('[data-kind="video"]')
  const retry = failed.getByTestId('editor-export-retry')
  await expect(retry).toBeVisible()
  await expect(record.getByTestId('editor-export-download')).toHaveCount(2)
  const subtitle = await downloadExportItem(page, record, 'subtitle')
  expect(subtitle.bytes.toString()).toContain('初版字幕：保留原音轨')
  const itemId = await failed.getAttribute('data-item-id')
  await record.screenshot({ path: '../../.cache/ux-cy-sound-pick/retry.png' })
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') posts.push(new URL(r.url()).pathname)
  })
  await retry.press('Enter')
  await expect(record.getByTestId('editor-export-download')).toHaveCount(3, { timeout: 30000 })
  expect(posts).toHaveLength(1)
  expect(posts[0]?.endsWith('/items/' + itemId + '/retry')).toBe(true)
  await expect(failed).toContainText('尝试 2 次')
  await expect(record.locator('[data-kind="subtitle"]')).toContainText('尝试 1 次')
  await expect(record.locator('[data-kind="project"]')).toContainText('尝试 1 次')
  await expect(draft).toHaveValue('未保存的字幕')
}
