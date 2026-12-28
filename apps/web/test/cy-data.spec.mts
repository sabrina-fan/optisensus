import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { bundleFixture } from '../../api/test/support/bundle-fixtures.mts'
import { openCyGalleryPanel } from './support/panel-navigation.mts'
import { uploadPdf } from './support/cy-011-book-studio-flow.mts'
import { initializeRevisionZero } from './support/cy-001-editor-flow.mts'
import {
  syntheticExternalAudio,
  syntheticNarratedVideo,
} from '../../api/test/support/sound-http-fixtures.mts'
import { ffmpegPathForTests, ffprobePathForTests } from '../../api/test/support/hypit-fixtures.mts'
import {
  closeParts,
  startEditorRuntime,
  uploadCyAsset,
  configureFixtures,
  generateProxyBytes,
  generateReplacementPng,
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

async function project(base: string, n: number) {
  const email = 'cy-data-' + n + '@example.test'
  const { cookie } = await createSessionAccount(base, email, '创作成员' + n)
  const workspaceId = await createWorkspace(base, email, '设计组' + n)
  await grantEntitlement(base, cookie, workspaceId, 'cy')
  const { id } = await createProject(base, cookie, workspaceId, 'cy', '配色练习')
  return { cookie, workspaceId, id }
}
async function publish(base: string, release: string) {
  const post = (path: string, body: object) =>
    permissionApiRequest(base, '/v1/admin/bundles/' + path, { method: 'POST', body, admin: true })
  const pre = await post('preflight', { release })
  expect(pre.status).toBe(200)
  expect(pre.body.counts).toMatchObject({ shared: 3, held: 1, failed: 0 })
  const body = { release, digest: pre.body.digest, targetUserId: null }
  expect((await post('publish', body)).status).toBe(201)
  expect((await post('publish', body)).status).toBe(200)
}
async function pick(page: Page) {
  const panel = page.getByTestId('cy-style')
  await panel.getByText('随包风格', { exact: true }).click({ timeout: 5000 })
  await panel.getByRole('searchbox').fill('HYPERFRAMES-one')
  await panel.getByRole('button', { name: /海面/ }).click()
  await expect(panel.getByRole('img')).toHaveJSProperty('naturalWidth', 240)
  return panel
}

type User = Awaited<ReturnType<typeof project>>
type Runtime = Awaited<ReturnType<typeof startEditorRuntime>>
type Flow = {
  runtime: Runtime
  page: Page
  info: TestInfo
  go: (user: User, route: string) => Promise<unknown>
}
async function resources(root: string) {
  const pixel = await generateReplacementPng()
  const input = JSON.stringify({
    root,
    pixel: pixel.toString('base64'),
    video: syntheticNarratedVideo().toString('base64'),
    wav: syntheticExternalAudio().toString('base64'),
  })
  const data: unknown = JSON.parse(
    execFileSync('python3', ['-B', '-m', 'tools.bundle_release.test_cy'], {
      cwd: resolve('../..'),
      input,
      encoding: 'utf8',
      timeout: 30000,
    }),
  )
  if (!Array.isArray(data) || typeof data[0] !== 'string' || typeof data[1] !== 'string')
    throw new Error('合成包准备失败')
  return { first: String(data[0]), next: String(data[1]) }
}
async function checkSoundAccess(page: Page, u: User) {
  const sounds = page.getByTestId('cy-sound')
  await sounds.getByText('随包声音', { exact: true }).click({ timeout: 4500 })
  await sounds.getByRole('button', { name: /水滴/ }).click()
  await expect(sounds.locator('audio')).toHaveCount(1)
  await expect(sounds.getByRole('link', { name: '进入本项目混音' })).toHaveAttribute(
    'href',
    '/workbench/cy/projects/' + u.id + '/editor?workspaceId=' + u.workspaceId + '#project-sound',
  )
  await sounds.getByText('随包声音', { exact: true }).click()
}
async function visuals({ runtime, page, info, go }: Flow, u: User) {
  const origin = runtime.web.base
  const by = (s: string) => page.getByTestId(s)
  await login(page, origin, u.cookie)
  await openCyGalleryPanel(page, origin, u.workspaceId, u.id)
  const panel = await pick(page)
  await panel.getByText('另存为图鉴模板').click()
  await expect(panel.getByRole('status')).toContainText('已另存')
  await expect(by('gallery-template')).toHaveCount(1)
  await panel.screenshot({ path: info.outputPath('gallery.png') })
  const link = new URL((await panel.getByRole('img').getAttribute('src'))!, origin).href
  const sample = panel.locator('video')
  await sample.evaluate(async (node) => {
    if (!(node instanceof HTMLVideoElement)) throw new Error('无样片')
    node.muted = true
    await node.play()
    node.pause()
  })
  await go(u, 'animation')
  await checkSoundAccess(page, u)
  const card = await pick(page)
  await card.getByLabel('卡片标题').fill('蓝色' + u.id.slice(-4))
  await card.getByText('创建卡片快照').click()
  await expect(card.getByRole('status')).toContainText('已保存')
  await expect(by('animation-snapshot-item')).toHaveCount(1)
  await card.screenshot({ path: info.outputPath('animation.png') })
  await go(u, 'books')
  await checkSoundAccess(page, u)
  await uploadPdf(page)
  await by('book-studio-generate-ideas').click()
  await by('book-studio-idea').first().getByTestId('book-studio-select-idea').click()
  await page.getByRole('button', { name: '视觉参考', exact: true }).click()
  const book = await pick(page)
  await expect(book.getByText('附参考样片套用')).toBeVisible()
  await book.getByText('附封面套用').click()
  await expect(by('book-studio-draft')).toHaveAttribute('data-revision', '1')
  await expect(by('book-visual-reference')).toContainText('海面 · HYPERFRAMES-one')
  await expect(by('book-visual-reference')).not.toContainText('版本不可读')
  await by('book-visual-reference').screenshot({ path: info.outputPath('books.png') })
  await book.getByText('附参考样片套用').click()
  await expect(by('book-studio-draft')).toHaveAttribute('data-revision', '2')
  await expect(by('book-visual-reference')).toContainText('HYPERFRAMES-one-v1.mp4')
  return link
}
async function editor({ runtime, page, go, info }: Flow, u: User, proxy: Buffer) {
  const base = runtime.api.base
  const by = (s: string) => page.getByTestId(s)
  const video = await uploadCyAsset(base, u.cookie, u.workspaceId, u.id, {
    bytes: syntheticNarratedVideo(),
    fileName: 'narration.mp4',
    contentType: 'video/mp4',
    name: '合成口播',
    category: 'video',
    purpose: 'source',
  })
  configureFixtures(runtime.simulator, video.versionId, proxy)
  await uploadCyAsset(base, u.cookie, u.workspaceId, u.id, {
    bytes: syntheticExternalAudio(),
    fileName: 'track.wav',
    contentType: 'audio/wav',
    name: '合成配乐',
    category: 'audio',
    purpose: 'reference',
  })
  await go(u, 'editor')
  await by('editor-source-select').selectOption(video.assetId)
  await initializeRevisionZero(page)
  const sounds = by('cy-sound')
  await sounds.getByText('随包声音').click()
  await sounds.getByRole('button', { name: /水滴/ }).click()
  await sounds.locator('audio').evaluate(async (a) => {
    if (!(a instanceof HTMLAudioElement)) throw new Error('无音频')
    await a.play()
    a.pause()
  })
  await sounds.getByText('替换动作音效').click()
  await expect(sounds.getByRole('status')).toContainText('已替换')
  await by('editor-sound-external-action').selectOption('music')
  await by('editor-sound-external-source').fill('合成配乐')
  await by('editor-sound-external-license').selectOption('CC0-1.0')
  await by('editor-sound-external-author').fill('QA')
  await by('editor-sound-external-add').click()
  await by('editor-sound-save').click()
  await expect(by('editor-sound-panel')).toHaveAttribute('data-current-revision', '1')
  await by('editor-sound-export').click()
  await expect(by('editor-sound-export-item')).toHaveAttribute('data-ok', 'true', { timeout: 15000 })
  await sounds.screenshot({ path: info.outputPath('sound.png') })
}
async function hub({ runtime, page, info, go }: Flow, u: User) {
  await login(page, runtime.web.base, u.cookie)
  await go(u, 'animation')
  const panel = page.getByTestId('cy-style')
  await panel.getByText('随包风格', { exact: true }).click()
  await panel.getByRole('searchbox').fill('HUB-GRID')
  await panel.getByRole('button', { name: /合成网格/ }).click()
  await panel.getByLabel('卡片标题').fill('独立排版')
  await panel.getByText('创建卡片快照').click()
  await expect(panel.getByRole('status')).toContainText('已保存 HUB-GRID v2')
  await expect(page.getByTestId('animation-snapshot-item')).toHaveCount(2)
  await expect(page.getByTestId('animation-template-document')).toContainText('独立排版')
  await panel.screenshot({ path: info.outputPath('hub.png') })
}
async function withdraw({ runtime, page, go }: Flow, u: User, next: string) {
  const base = runtime.api.base,
    origin = runtime.web.base
  const by = (s: string) => page.getByTestId(s)
  await go(u, 'animation')
  await expect(by('animation-snapshot-item')).toHaveCount(1)
  const current = await pick(page)
  const src = new URL((await current.getByRole('img').getAttribute('src'))!, origin).href
  const preview = new URL((await current.locator('video').getAttribute('src'))!, origin).href
  expect((await page.request.get(preview, { headers: { range: 'bytes=0-63' } })).status()).toBe(206)
  const bundleId = new URL(src).pathname.split('/').at(-3)
  const create = (body: object) =>
    permissionApiRequest(
      base,
      '/v1/workbench/workspaces/' + u.workspaceId + '/workbenches/cy/gallery/templates',
      { method: 'POST', body, cookie: u.cookie },
    )
  expect((await create({ bundleId, authorization: { status: 'authorized' } })).status).toBe(400)
  expect((await create({ bundleId: bundleId?.replace('bnd_', 'bcp_') })).status).toBe(400)
  await revokeEntitlement(base, u.cookie, u.workspaceId, 'cy')
  expect((await create({ bundleId })).status).toBe(403)
  const path = '/v1/workbench/workspaces/' + u.workspaceId + '/workbenches/cy/bundles'
  expect((await permissionApiRequest(base, path, { cookie: u.cookie })).status).toBe(403)
  expect((await page.request.get(src)).status()).toBe(403)
  expect((await page.request.get(preview)).status()).toBe(403)
  await grantEntitlement(base, u.cookie, u.workspaceId, 'cy')
  expect(
    (
      await permissionApiRequest(base, '/v1/admin/bundles/' + next + '/withdraw', {
        admin: true,
        method: 'POST',
        body: {},
      })
    ).status,
  ).toBe(200)
  expect((await page.request.get(src)).status()).toBe(404)
  expect((await page.request.get(preview)).status()).toBe(404)
  expect((await create({ bundleId })).status).toBe(404)
  await current.getByText('创建卡片快照').click()
  await expect(current.getByRole('status')).toContainText('下架')
  await expect(by('animation-snapshot-item')).toHaveCount(1)
}
test('CY-DATA · 两人检索、应用、回访和下架', async ({ page }, info) => {
  const files = bundleFixture()
  const runtime = await startEditorRuntime({
    partSizeBytes: 1024 * 1024,
    batchLabel: 'cydata',
    extraEnv: {
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
      OPTISENSUS_BUNDLE_ROOT: files.root,
    },
  })
  try {
    const { first, next } = await resources(files.root)
    const origin = runtime.web.base,
      base = runtime.api.base
    const blocked: string[] = []
    await blockExternal(
      page,
      origin,
      blocked,
      [runtime.platform.url, runtime.gateway.url, runtime.simulator.url].map((u) => new URL(u).origin),
    )
    page.setDefaultTimeout(9000)
    const users = [await project(base, 1), await project(base, 2)]

    await publish(base, first)
    const proxy = await generateProxyBytes()
    const go = (u: (typeof users)[number], route: string) =>
      page.goto(origin + '/workbench/cy/projects/' + u.id + '/' + route + '?workspaceId=' + u.workspaceId)
    let link = ''
    const by = (s: string) => page.getByTestId(s)
    for (const u of users) {
      const flow = { runtime, page, info, go }
      link = await visuals(flow, u)
      await editor(flow, u, proxy)
    }
    expect((await page.request.get(link)).status()).toBe(200)

    await publish(base, next)
    expect((await page.request.get(link)).status()).toBe(404)
    for (const u of users) {
      await login(page, origin, u.cookie)
      await go(u, 'animation')
      await expect(by('animation-template-document')).toContainText('蓝色' + u.id.slice(-4))
      await go(u, 'books')
      await expect(by('book-visual-reference')).toContainText('海面 · HYPERFRAMES-one · v1')
      await go(u, 'editor')
      await expect(by('editor-sound-music')).toContainText('track.wav')
      await expect(by('editor-sound-external-item')).toHaveCount(2)
    }
    await hub({ runtime, page, go, info }, users[0]!)
    await login(page, origin, users[1]!.cookie)
    await withdraw({ runtime, page, go, info }, users[1]!, next)
    expect(blocked).toEqual([])
  } finally {
    await closeParts(runtime)
    files.close()
  }
})
