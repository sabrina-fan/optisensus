import { readFileSync } from 'node:fs'
import { inviteMember, acceptInvitation } from '../../api/test/support/permissions-http-flow.mts'
import { expect, test, type Page, type Route } from '@playwright/test'
import { resolve } from 'node:path'
import type { CanvasProject, CanvasDeriveInput } from '../lib/canvas-archive-client.ts'
import { login, withAssistant } from './support/qa-ica-browser.mts'

test.use({ viewport: { width: 1440, height: 900 }, trace: 'off', video: 'off' })

function scene(): CanvasProject {
  const date = '2026-12-27T00:00:00Z'
  const media = ['video/webm', 'audio/wav'].map((mimeType, i) => ({
    mimeType,
    path: 'files/' + i,
    bytes: 128,
    storageKey: 'private-' + i,
  }))
  const nodes = media.map(({ storageKey }, i) => ({
    id: i ? 'audio:track' : 'video:cut',
    type: i ? 'audio' : 'video',
    title: i ? '合成声音' : '合成片段',
    position: { x: 130 + i * 420, y: 140 },
    width: 368,
    height: 252,
    ports: [],
    metadata: { storageKey },
  }))
  return {
    id: 'scene',
    name: '剪辑演练',
    status: 'active',
    createdAt: date,
    updatedAt: date,
    deletedAt: null,
    version: 1,
    document: {
      nodes,
      media,
      edges: [],
      viewport: { x: 0, y: 0, k: 1 },
      backgroundMode: 'dots',
      showImageInfo: true,
      chatSessions: [],
      activeChatId: null,
      agentConfig: null,
      autoTitlePending: false,
      sidePanel: { open: false, width: 320 },
      agentPanel: { open: false, width: 320 },
    },
  }
}

function simulate() {
  const canvas = scene()
  const posts: CanvasDeriveInput[] = []
  async function derive(route: Route) {
    expect(route.request().method()).toBe('POST')
    posts.push(route.request().postDataJSON())
    if (posts.length === 1) return route.fulfill({ status: 202, json: { status: 'pending' } })
    if (posts.length === 3)
      return route.fulfill({ status: 403, json: { code: 'DENIED', message: '没有剪辑权限' } })
    if (posts.length === 4) return route.abort()
    const { sourceNodeId, operation } = posts.at(-1)!
    const nodeId = 'clip' + posts.length,
      edgeId = 'line' + posts.length
    const source = canvas.document.nodes.find((n) => n.id === sourceNodeId)!
    canvas.version++
    canvas.document.nodes.push({
      ...source,
      id: nodeId,
      type: operation === 'video-trim' ? 'video' : 'audio',
      metadata: operation === 'audio-extract' ? { storageKey: 'private-1' } : source.metadata,
      position: { x: 130, y: 460 },
    })
    canvas.document.edges.push({
      id: edgeId,
      fromNodeId: sourceNodeId,
      toNodeId: nodeId,
      fromPortId: 'out',
      toPortId: 'in',
    })
    return route.fulfill({ json: { status: 'ok', canvas, derived: { nodeId, edgeId } } })
  }
  async function serve(route: Route) {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/canvases'))
      return route.fulfill({ json: { status: 'ok', canvases: [canvas] } })
    if (url.pathname.endsWith('/scene')) return route.fulfill({ json: { status: 'ok', canvas } })
    if (url.pathname.endsWith('/scene/media/derive')) return derive(route)
    if (!url.pathname.endsWith('/scene/media/preview')) return route.continue()
    const audio = url.searchParams.get('nodeId') === 'audio:track'
    return route.fulfill({
      path: resolve('public/ic-003/fixtures', audio ? 'pace-sample.wav' : 'cfr30-sample.webm'),
      contentType: audio ? 'audio/wav' : 'video/webm',
    })
  }
  return { posts, serve, canvas }
}

async function edit(page: Page, kind: '视频' | '音频', path: string) {
  const board = page.getByTestId('board')
  await board.locator(kind === '视频' ? '[data-node="video:cut"]' : '[data-node="audio:track"]').focus()
  await board.getByRole('button', { name: '剪辑' + kind }).click()
  const dialog = page.getByRole('dialog', { name: kind + '截取' })
  await expect(dialog.getByRole('button', { name: '截取' + kind })).toBeEnabled()
  if (kind === '音频') await expect(dialog.getByRole('img', { name: '音频波形' })).toBeVisible()
  await dialog.getByRole('slider', { name: '选区起点' }).press('Shift+ArrowRight')
  if (kind === '视频') {
    await dialog.getByRole('button', { name: '试看选区' }).click()
    await expect
      .poll(() => dialog.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0.15)
    await dialog.getByRole('button', { name: '暂停' }).click()
  }
  await page.screenshot({ path })
  return dialog
}

test('UI-004 IC-003 正式画布使用模拟派生接口，重开和断线仅手动恢复原请求', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('derive')
    await login(page, origin, group.account.cookie)
    const { serve, posts } = simulate()
    await page.route(origin + '/api/ic/canvas/' + group.workspaceId + '/canvases**', serve)
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    const board = page.getByTestId('board')
    const resume = board.getByRole('button', { name: '恢复媒体操作' })
    const video = await edit(page, '视频', info.outputPath('video.png'))
    await video.getByRole('button', { name: '截取视频' }).click()
    await expect(resume).toBeEnabled()
    expect(posts[0]).toEqual({
      expectedVersion: 1,
      operation: 'video-trim',
      sourceNodeId: 'video:cut',
      startMs: 100,
      endMs: expect.any(Number),
      requestId: expect.stringMatching(/^[a-f0-9-]{36}$/u),
    })
    await page.reload()
    await expect(resume).toBeEnabled()
    expect(posts).toHaveLength(1)
    await resume.click()
    await expect(board.locator('[data-node="clip2"]')).toBeVisible()
    expect(posts[1]).toEqual(posts[0])
    await page.reload()
    await expect(board.getByTestId('board-node')).toHaveCount(3)
    const extract = await edit(page, '视频', info.outputPath('extract.png'))
    await extract.getByText('分离完整音轨').click()
    await expect(extract.getByRole('alert')).toContainText('没有剪辑权限')
    expect(posts[2]).toEqual({
      expectedVersion: 2,
      operation: 'audio-extract',
      sourceNodeId: 'video:cut',
      requestId: expect.any(String),
    })
    await extract.getByRole('button', { name: '关闭' }).click()
    const audio = await edit(page, '音频', info.outputPath('audio.png'))
    await audio.getByRole('button', { name: '截取音频' }).click()
    await expect(resume).toBeEnabled()
    expect(posts[3]).toMatchObject({ operation: 'audio-trim', sourceNodeId: 'audio:track', startMs: 100 })
    await resume.click()
    await expect(board.getByTestId('board-node')).toHaveCount(4)
    expect(posts[4]).toEqual(posts[3])
    expect(posts).toHaveLength(5)
    await extractFromPanel(page, posts)
  })
})

test('IC-003 查看者和未保存的画布不能发单，切换工作空间隔离未决操作', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('owner')
    const { group: reader } = await h.scenario('reader')
    const ctx = h.context()
    const invitation = await inviteMember(
      ctx,
      group.account.cookie,
      group.workspaceId,
      reader.account.email,
      'viewer',
    )
    await acceptInvitation(ctx, reader.account.cookie, invitation)
    const { posts, serve, canvas } = simulate()
    await page.route(origin + '/api/ic/canvas/*/canvases**', serve)
    const url = origin + '/ic-001/canvas?workspaceId='
    await login(page, origin, reader.account.cookie)
    await page.goto(url + group.workspaceId)
    const board = page.getByTestId('board')
    const video = board.locator('[data-node="video:cut"]')
    const trim = board.getByRole('button', { name: '剪辑视频' })
    await video.focus()
    await expect(trim).toBeDisabled()
    await expect(page.getByTestId('canvas-derive-panel').getByRole('button')).toBeDisabled()
    await expect(page.getByTestId('board-status')).toContainText('只读')
    await page.goto(url + reader.workspaceId)
    const dialog = await edit(page, '视频', info.outputPath('owner.png'))
    await dialog.getByRole('button', { name: '关闭' }).click()
    await board.getByRole('button', { name: '放大画布' }).click()
    await expect(page.getByTestId('board-status')).toContainText('有未保存的修改')
    await expect(trim).toBeDisabled()
    expect(posts).toHaveLength(0)
    page.once('dialog', (d) => d.accept())
    await page.reload()
    await video.focus()
    await trim.click()
    await page.getByRole('button', { name: '分离完整音轨' }).click()
    const resume = board.getByRole('button', { name: '恢复媒体操作' })
    await expect(resume).toBeEnabled()
    await page.goto(url + group.workspaceId)
    await video.focus()
    await expect(trim).toBeDisabled()
    await expect(resume).toHaveCount(0)
    canvas.version = 4
    await page.goto(url + reader.workspaceId)
    await expect(resume).toBeEnabled()
    expect(posts).toHaveLength(1)
    canvas.version = 1
    await resume.click()
    await expect(resume).toHaveCount(0)
    await expect(page.getByTestId('board-status')).toContainText('v4')
    await expect(board.getByTestId('board-node')).toHaveCount(2)
    expect(posts[1]).toEqual(posts[0])
  })
})

async function extractFromPanel(page: Page, posts: CanvasDeriveInput[]) {
  const board = page.getByTestId('board')
  const panel = page.getByTestId('canvas-derive-panel')
  await panel.getByRole('combobox').selectOption('video:cut')
  await panel.getByRole('button', { name: '截取视频或分离音轨' }).click()
  await page.getByRole('button', { name: '分离完整音轨' }).click()
  await expect(board.locator('[data-node="clip6"]')).toHaveAttribute('data-kind', 'audio')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('3')
  await expect(board.locator('[data-node="video:cut"]')).toHaveCount(1)
  expect(posts[5]).toEqual({
    expectedVersion: 3,
    operation: 'audio-extract',
    sourceNodeId: 'video:cut',
    requestId: expect.any(String),
  })
}

async function partialVideo(route: Route) {
  const data = readFileSync(resolve('public/ic-003/fixtures/cfr30-sample.webm'))
  const match = /^bytes=(\d+)-(\d*)$/u.exec(route.request().headers().range ?? '')
  if (!match) return route.fulfill({ contentType: 'video/webm', body: data })
  const start = Number(match[1])
  const end = Math.min(data.length - 1, Number(match[2] || data.length - 1))
  return route.fulfill({
    status: 206,
    contentType: 'video/webm',
    headers: {
      'Accept-Ranges': 'bytes',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + data.length,
    },
    body: data.subarray(start, end + 1),
  })
}

test('IC-003 正式入口切源时回收 200 临时预览，206 直接定位', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('range')
    await login(page, origin, group.account.cookie)
    const { serve, posts, canvas } = simulate()
    const base = origin + '/api/ic/canvas/' + group.workspaceId + '/canvases'
    await page.route(base + '**', serve)
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    const dialog = await edit(page, '视频', info.outputPath('full.png'))
    const local = await dialog.locator('video').evaluate((v: HTMLVideoElement) => v.currentSrc)
    expect(local).toMatch(/^blob:http:\/\/127\.0\.0\.1:/u)
    await dialog.getByRole('button', { name: '关闭' }).click()
    const audio = await edit(page, '音频', info.outputPath('wave.png'))
    await expect
      .poll(() =>
        page.evaluate(
          (url) =>
            fetch(url).then(
              () => true,
              () => false,
            ),
          local,
        ),
      )
      .toBe(false)
    await audio.getByRole('button', { name: '关闭' }).click()
    const preview = base + '/scene/media/preview?version=1&nodeId=video%3Acut'
    await cancelOldSource(page, preview)
    await page.route(preview, partialVideo)
    const range = page.waitForResponse((r) => r.url() === preview && r.status() === 206, { timeout: 10000 })
    const video = await edit(page, '视频', info.outputPath('partial.png'))
    expect((await range).headers()['content-range']).toMatch(/^bytes 0-/u)
    await expect(video.locator('video')).toHaveAttribute(
      'src',
      new URL(preview).pathname + new URL(preview).search,
    )
    await video.getByRole('button', { name: '关闭' }).click()
    canvas.document.media[0]!.bytes = 512 * 1024 * 1024 + 1
    await page.reload()
    await page.getByTestId('board').locator('[data-node="video:cut"]').focus()
    await expect(page.getByRole('button', { name: '剪辑视频' })).toHaveCount(0)
    await expect(page.getByTestId('canvas-derive-panel').locator('option')).toHaveCount(1)
    expect(posts).toHaveLength(0)
  })
})

async function cancelOldSource(page: Page, url: string) {
  const isFallback = (r: import('@playwright/test').Request) =>
    r.url() === url && r.resourceType() === 'fetch'
  const requested = page.waitForRequest(isFallback, { timeout: 10000 })
  let held: Route | undefined
  const intercept = async (route: Route) => {
    if (!isFallback(route.request())) return route.fallback()
    held = route
  }
  await page.route(url, intercept)
  try {
    const board = page.getByTestId('board')
    await board.locator('[data-node="video:cut"]').focus()
    await board.getByRole('button', { name: '剪辑视频' }).click()
    const request = await requested
    const cancelled = page.waitForEvent('requestfailed', { predicate: (r) => r === request, timeout: 6000 })
    await page.getByRole('dialog', { name: '视频截取' }).getByRole('button', { name: '关闭' }).click()
    await cancelled
    await expect(page.getByRole('dialog')).toHaveCount(0)
  } finally {
    await held?.abort()
    await page.unroute(url, intercept)
  }
}
