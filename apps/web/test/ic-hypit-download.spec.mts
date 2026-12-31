import { withAssistant } from './support/qa-ica-browser.mts'
import { openBoard } from './support/hypit-board.mts'

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Page, type Route } from '@playwright/test'
import { syntheticVideo } from '../../api/test/support/jm-008-reference-http-media.mts'
import { nodeHost } from './ic-node-html.mts'

test.use({ trace: 'off', video: 'off', viewport: { width: 1360, height: 1120 } })
const site = 'https://node.invalid'
const base = '/api/workbench/workspaces/w/workbenches/ic/projects/p/hypit/builds'
const path = base + '/run-1'
const html = `<main style="font:18px system-ui;margin:4em;color:#153533">
<h2>河畔短片 · 发布成功</h2><p>河畔.mp4 · video/mp4 · v1</p>
<button disabled>下载 MP4</button> <output></output></main>
<script type="module">
import {transfer} from '/entry.js'
const button=document.querySelector('button'), result=document.querySelector('output')
button.onclick=async()=>{
result.value='取件中'
try{
await transfer('${path}',window.run,new AbortController().signal)
result.value='校验通过 · 已请求下载 '+window.run.output.bytes+' 字节'
}catch{result.value='取件失败'}
}
button.disabled=false
</script>`

function sample() {
  const video = syntheticVideo({ width: 320, height: 180, seconds: 0.5, color: 'green', audioHz: 440 })
  const output = {
    assetId: 'asset',
    fileName: '河畔.mp4',
    bytes: video.length,
    versionId: 'v1',
    sha256: createHash('sha256').update(video).digest('hex'),
  }
  const grant = {
    url: site + '/platform-api/v1/cos/grants/g1?sig=synthetic',
    grantId: 'g1',
    method: 'GET',
    purpose: 'transfer',
    versionId: 'v1',
    expiresAt: new Date(Date.now() + 55000).toISOString(),
  }
  return { video, output, grant, posts: 0, gets: 0, fileName: output.fileName, mode: 'ok' }
}
type Sample = ReturnType<typeof sample>
async function issue(route: Route, f: Sample) {
  expect(route.request().method()).toBe('POST')
  expect(route.request().postDataJSON()).toEqual({})
  f.posts++
  if (f.mode === 'denied') return route.fulfill({ status: 403, json: { code: 'HYPIT_FORBIDDEN' } })
  return route.fulfill({ json: { status: 'ok', fileName: f.fileName, grant: f.grant } })
}
async function storage(page: Page, f: Sample) {
  await page.context().addCookies([{ name: 'session', value: 'synthetic', url: site }])
  await page.route(site + '/platform-api/**', async (route) => {
    const headers = await route.request().allHeaders()
    expect([headers.cookie, headers.authorization, headers.referer]).toEqual([
      undefined,
      undefined,
      undefined,
    ])
    expect(route.request().method()).toBe('GET')
    f.gets++
    if (f.mode === 'pending') return
    if (f.mode === 'redirect')
      return route.fulfill({ status: 302, headers: { location: site + '/redirect' } })
    if (f.mode === 'mime') return route.fulfill({ contentType: 'text/plain', body: f.video })
    if (f.mode === 'short') return route.fulfill({ contentType: 'video/mp4', body: f.video.subarray(1) })
    if (f.mode === 'corrupt') {
      const body = Buffer.from(f.video)
      body[body.length - 1] = body[body.length - 1]! ^ 1
      return route.fulfill({ contentType: 'video/mp4', body })
    }
    return route.fulfill({ contentType: 'video/mp4', body: f.video })
  })
}
async function saved(page: Page, f: Sample, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), click()])
  expect(download.suggestedFilename()).toBe(f.output.fileName)
  expect(readFileSync(await download.path()).equals(f.video)).toBe(true)
}
async function rejectedGrants(f: Sample, reject: () => Promise<void>) {
  const original = { ...f.grant }
  for (const patch of [
    { versionId: 'v2' },
    { purpose: 'preview' },
    { grantId: 'g2' },
    { expiresAt: new Date(0).toISOString() },
    { url: original.url.replace('node.invalid', 'untrusted.invalid') },
    { url: original.url.replace('https:', 'http:') },
    { url: original.url + '&sig=other' },
    { url: original.url.replace('node.invalid', '127.0.0.1') },
  ]) {
    f.grant = { ...original, ...patch }
    await reject()
  }
  f.grant = original
  f.fileName = '另一版.mp4'
  await reject()
  expect(f.gets).toBe(0)
  f.fileName = f.output.fileName
  f.mode = 'denied'
  await reject()
  expect(f.gets).toBe(0)
}
test('IC-HYPIT-DOWNLOAD 独立 HTML 非回环 HTTPS 取件', async ({ page }) => {
  const f = sample()
  const unexpected = await nodeHost(page, '../lib/ic/assistant/hypit-transfer.ts', html, (route) => {
    expect(new URL(route.request().url()).pathname).toBe(path + '/transfer')
    return issue(route, f)
  })
  await storage(page, f)
  const select = (state: string) =>
    page.evaluate(
      ({ state, output }) => {
        Object.assign(window, { run: { state, output } })
      },
      { state, output: f.output },
    )
  let downloads = 0
  page.on('download', () => downloads++)
  await select('running')
  const click = () => page.getByRole('button').click()
  const reject = async () => {
    await page.locator('output').evaluate((el) => {
      el.textContent = ''
    })
    await click()
    await expect(page.locator('output')).toHaveText('取件失败')
  }
  await reject()
  expect(f.posts).toBe(0)
  await select('succeeded')
  await rejectedGrants(f, reject)
  for (const mode of ['redirect', 'mime', 'short', 'corrupt']) {
    f.mode = mode
    await reject()
  }
  expect([f.gets, downloads]).toEqual([4, 0])
  f.mode = 'ok'
  const before = f.posts
  await saved(page, f, click)
  await expect(page.locator('output')).toContainText('校验通过')
  expect([f.posts - before, f.gets, downloads]).toEqual([1, 5, 1])
  expect(unexpected).toEqual([])
  await page.locator('main').screenshot({ path: '../../.cache/hypit/html.png' })
})

async function website(page: Page, origin: string) {
  await page.route(site + '/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const headers = await request.allHeaders()
    const response = await page.request.fetch(origin + url.pathname + url.search, {
      method: request.method(),
      headers: { ...headers, host: new URL(origin).host, origin, referer: origin + '/' },
      ...(request.postDataBuffer() ? { data: request.postDataBuffer()! } : {}),
      maxRedirects: 0,
    })
    return route.fulfill({ response })
  })
}
async function mockPublished(
  page: Page,
  f: Sample,
  { workspace, project, canvasId }: { workspace: string; project: string; canvasId: string },
  now: string,
) {
  const run = {
    draftId: 'run-1',
    runId: 'run-1',
    canvasId,
    canvasVersion: 1,
    snapshotSha256: 'a'.repeat(64),
    target: '河畔短片',
    width: 320,
    height: 180,
    frameRate: 24,
    frameCount: 12,
    durationSeconds: 0.5,
    canSubmit: false,
    blockedCode: null,
    expiresAt: now,
    createdAt: now,
    updatedAt: now,
    revision: 3,
    attempt: 1,
    state: 'succeeded',
    code: null,
    output: f.output,
  }
  const endpoint =
    site + '/api/workbench/workspaces/' + workspace + '/workbenches/ic/projects/' + project + '/hypit/builds'
  await page.route(endpoint + '**', (route) => {
    const suffix = route.request().url().slice(endpoint.length)
    if (suffix === '/run-1/transfer') return issue(route, f)
    expect(route.request().method()).toBe('GET')
    expect(['/run-1', '?canvasId=' + canvasId]).toContain(suffix)
    return route.fulfill({ json: { status: 'ok', ...(suffix === '/run-1' ? { run } : { runs: [run] }) } })
  })
  await storage(page, f)
}
test('IC-HYPIT-DOWNLOAD 正式助手过期重取，取消不落盘', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    await website(page, origin)
    const { field, grant, canvas, project, workspace } = await openBoard(page, h, site)
    await field('grant-tool-hypit_build_svml').check()
    await grant()
    const f = sample()
    const now = new Date().toISOString()
    await mockPublished(page, f, { workspace, project, canvasId: canvas.id }, now)
    const card = field('hypit-build')
    const click = (name: string) => card.getByRole('button', { name }).click({ timeout: 6000 })
    await field('build-project').selectOption(project, { timeout: 8000 })
    await click('最近构建')
    await click('发布成功')
    let downloads = 0
    page.on('download', () => downloads++)
    f.grant.expiresAt = now
    const download = () => click('下载 MP4')
    await download()
    await expect(card.getByRole('alert')).toContainText('校验失败')
    expect([f.posts, f.gets, downloads]).toEqual([1, 0, 0])
    await card.screenshot({ path: '../../.cache/hypit/retry.png' })
    f.grant = sample().grant
    f.mode = 'pending'
    const fetching = page.waitForRequest((req) => new URL(req.url()).pathname.startsWith('/platform-api/'), {
      timeout: 5000,
    })
    await download()
    await fetching
    await expect(card.getByText('取消下载')).toBeVisible()
    await card.screenshot({ path: '../../.cache/hypit/cancel.png' })
    await click('取消下载')
    f.mode = 'ok'
    await saved(page, f, download)
    await expect(card).toContainText('已请求下载')
    expect([f.posts, f.gets, downloads]).toEqual([3, 2, 1])
    await card.screenshot({ path: '../../.cache/hypit/react.png' })
    f.mode = 'denied'
    await download()
    await expect(card.getByRole('alert')).toContainText('权限')
    await expect(card.getByText('下载 MP4')).toHaveCount(0)
    expect([f.posts, f.gets, downloads]).toEqual([4, 2, 1])
  })
})
