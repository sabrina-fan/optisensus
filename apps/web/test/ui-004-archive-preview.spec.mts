import { expect, test, type Page, type Route } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildZip } from '../../api/test/support/imports-zip-builder.mts'
import { root } from './support/identity-fixtures.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { createSessionAccount, createWorkspace, grantEntitlement } from './support/permissions-web-api.mts'

test.use({ trace: 'off', video: 'off', viewport: { width: 1440, height: 900 } })
const evidence = resolve(root, '.cache/ui-preview')
const samples = [
  ['image:cover', 'image/png', 'mask-sample.png', '画面', 110, 118],
  ['video:cut', 'video/webm', 'cfr30-sample.webm', '片段', 520, 118],
  ['audio:track', 'audio/wav', 'pace-sample.wav', '声音', 960, 118],
  ['image:retry', 'image/png', 'mask-sample-2.png', '重试样本', 110, 444],
  ['image:far', 'image/png', 'mask-sample.png', '远处', 2800, 118],
] as const
const media = samples.map(([id, mimeType, file, title, x, y]) => {
  const data = readFileSync(resolve(root, 'apps/web/public/ic-003/fixtures', file))
  const path = 'projects/scene/files/' + id.replace(':', '-') + '-' + file
  const storageKey = 'private-ref-' + id
  const metadata = { storageKey, mimeType, bytes: data.length }
  const node = {
    id,
    title,
    position: { x, y },
    type: mimeType.split('/')[0],
    width: 368,
    height: 252,
    metadata,
  }
  return { node, file: { path, ...metadata }, data }
})
function archive() {
  const exportedAt = '2026-12-22T10:00:00.000Z'
  const project = {
    createdAt: exportedAt,
    updatedAt: exportedAt,
    id: 'scene',
    title: '媒体走读',
    nodes: media.map((m) => m.node),
    connections: [],
    viewport: { x: 0, y: 0, k: 1 },
  }
  const manifest = {
    exportedAt,
    app: 'infinite-canvas',
    version: 3,
    projects: [{ project, files: media.map((m) => m.file) }],
  }
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(manifest) },
    ...media.map((m) => ({ name: m.file.path, data: m.data })),
  ])
}

async function open(page: Page, services: Awaited<ReturnType<typeof startWebServices>>) {
  const { apiBase, webBase } = services
  const email = 'archive@example.test'
  const { cookie } = await createSessionAccount(apiBase, email, 'preview')
  const workspace = await createWorkspace(apiBase, email, '媒体工作室')
  await grantEntitlement(apiBase, cookie, workspace, 'ic')
  const index = cookie.indexOf('=')
  await page
    .context()
    .addCookies([
      { url: webBase, name: cookie.slice(0, index), value: cookie.slice(index + 1).split(';')[0]! },
    ])
  await page.goto(webBase + '/ic-001/canvas?workspaceId=' + workspace)
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await page
    .getByTestId('archive-file-input')
    .setInputFiles({ name: 'scene.zip', mimeType: 'application/zip', buffer: archive() })
  await page.getByTestId('archive-import-button').click()
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  await expect(page.getByTestId('board-node')).toHaveCount(5)
  await page.evaluate(() => window.scrollTo(0, 0))
  return workspace
}

async function serve(route: Route, requests: string[]) {
  const request = route.request()
  const url = new URL(request.url())
  requests.push(url.pathname + url.search)
  const id = url.searchParams.get('nodeId')
  const entry = media.find((item) => item.node.id === id)
  if (!entry) return route.fulfill({ status: 404 })
  if (id === 'image:retry' && requests.filter((path) => path.includes('retry')).length === 1)
    return route.fulfill({ status: 403 })
  if (process.env.UI004_REAL_PREVIEW === '1') return route.continue()
  return reply(route, entry)
}
async function reply(route: Route, { file, data }: (typeof media)[number]) {
  const range = await route.request().headerValue('range')
  const match = range?.match(/^bytes=(\d+)-(\d*)$/u)
  const start = Number(match?.[1] ?? 0)
  const end = match?.[2] ? Math.min(data.length - 1, Number(match[2])) : data.length - 1
  if (start > end)
    return route.fulfill({ status: 416, headers: { 'content-range': 'bytes */' + data.length } })
  const body = data.subarray(start, end + 1)
  await route.fulfill({
    status: range ? 206 : 200,
    body,
    headers: {
      'Content-Type': file.mimeType,
      'Content-Length': String(body.length),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
      ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + data.length } : {}),
    },
  })
}

test('归档媒体按画布版本和节点可见性预览、播放、重试及重开', async ({ page }) => {
  const services = await startWebServices()
  console.log('临时端口', new URL(services.apiBase).port, new URL(services.webBase).port)
  try {
    const blocked: string[] = [],
      requests: string[] = []
    await blockExternal(page, services.webBase, blocked)
    const partial: string[] = []
    page.on('response', (r) => {
      if (r.status() === 206) partial.push(r.url())
    })
    await page.route(services.webBase + '/api/ic/canvas/**/media/preview?*', (route) =>
      serve(route, requests),
    )
    const workspace = await open(page, services)
    const board = page.getByTestId('board')
    await page.screenshot({ path: resolve(evidence, 'opened.png') })
    const image = board.getByRole('img', { name: '画面' })
    await expect(image).toBeVisible()
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    const id = await page.getByTestId('canvas-detail').getAttribute('data-canvas-id')
    const base = '/api/ic/canvas/' + workspace + '/canvases/' + id + '/media/preview?version='
    expect(requests).toContain(base + '1&nodeId=image%3Acover')
    expect(requests.join(' ')).not.toMatch(/far|private-ref/u)
    await playback(page)
    expect(partial.some((url) => url.includes('video%3Acut'))).toBe(true)
    expect(partial.some((url) => url.includes('audio%3Atrack'))).toBe(true)
    await reopen(page, base, requests)
    expect(requests.every((p) => p.startsWith(base) && !p.includes('private-ref'))).toBe(true)
    console.log(
      '预览模式',
      process.env.UI004_REAL_PREVIEW === '1' ? '同源服务' : '合成回执',
      '206 次数',
      partial.length,
      '请求数',
      requests.length,
    )
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function playback(page: Page) {
  const board = page.getByTestId('board')
  const retry = board.getByRole('article', { name: '重试样本' })
  await expect(retry.getByRole('alert')).toContainText('预览失败')
  await expect(board).not.toContainText('private-ref')
  await page.screenshot({ path: resolve(evidence, 'denied.png') })
  await retry.getByRole('button', { name: '重试预览' }).press('Enter')
  await expect
    .poll(() => retry.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0)
  for (const name of ['声音', '片段']) {
    const card = board.getByRole('article', { name })
    const media = card.locator('video,audio')
    await media.evaluate(async (el: HTMLMediaElement) => {
      el.muted = true
      await el.play()
      el.currentTime = 1.1
    })
    await expect(card).toContainText(/0:01 \/ 0:0[23]/u)
    await media.evaluate((el: HTMLMediaElement) => el.pause())
    await expect(media).toHaveJSProperty('controls', true)
  }
  await page.mouse.move(20, 128)
  await page.screenshot({ path: resolve(evidence, 'after.png') })
  for (const name of ['声音', '画面', '片段']) {
    const card = board.getByRole('article', { name })
    await card.focus()
    await board.getByRole('button', { name: '放大预览' }).press('Enter')
    const dialog = page.getByRole('dialog', { name: '素材预览' })
    await expect(dialog.locator('img,video,audio')).toBeVisible()
    if (name === '画面') await expect(dialog).toContainText('200 × 120')
    else await expect(dialog).toContainText(/0:01 \/ 0:0[23]/u)
    if (name === '片段') {
      await decoded(dialog.locator('video'))
      await page.screenshot({ path: resolve(evidence, 'expanded.png') })
    }
    if (name === '声音')
      await dialog.locator('audio').evaluate((el: HTMLMediaElement) => {
        el.currentTime = 2.2
      })
    await page.keyboard.press('Escape')
    if (name === '声音') await expect(card).toContainText('0:02 / 0:03')
    await expect(dialog).toHaveCount(0)
  }
  await expect(page.getByRole('button', { name: '保存画布', exact: true })).toBeDisabled()
}

async function reopen(page: Page, base: string, requests: string[]) {
  const board = page.getByTestId('board')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('适应').click()
  await expect.poll(() => requests.includes(base + '1&nodeId=image%3Afar')).toBe(true)
  const saving = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/document'))
  await button('保存画布').click()
  expect((await saving).postData()).not.toMatch(/media\/preview|base64,|blob:/u)
  const path = base + '2&nodeId=image%3Acover'
  await expect.poll(() => requests.includes(path)).toBe(true)
  await button('新建空白画布').click()
  await expect(board.locator('img,video,audio')).toHaveCount(0)
  const count = requests.filter((p) => p === path).length
  await page.getByTestId('canvas-item').filter({ hasText: '媒体走读' }).click()
  await expect(board.getByTestId('board-node')).toHaveCount(5)
  await board.scrollIntoViewIfNeeded()
  await expect.poll(() => requests.filter((p) => p === path).length).toBeGreaterThan(count)
  await expect(board.getByRole('article', { name: '画面' })).toContainText('200 × 120')
  await page.setViewportSize({ width: 390, height: 844 })
  await button('适应').click()
  await board.getByRole('article', { name: '片段' }).focus()
  await button('放大预览').click()
  const viewer = page.getByRole('dialog', { name: '素材预览' })
  await expect(viewer.locator('video')).toBeVisible()
  await expect(viewer).toContainText('0:00 / 0:02')
  await decoded(viewer.locator('video'))
  await page.screenshot({ path: resolve(evidence, 'narrow.png') })
  await page.keyboard.press('Escape')
}

async function decoded(video: import('@playwright/test').Locator) {
  await expect
    .poll(() =>
      video.evaluate((el: HTMLVideoElement) => !el.seeking && el.readyState >= 2 && el.videoWidth > 0),
    )
    .toBe(true)
}
