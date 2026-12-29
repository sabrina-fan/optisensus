import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { createHash, X509Certificate } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { chromium, expect, type Page, type Response } from '@playwright/test'
import { freePort, startOnPort } from '../../../tools/dev/services-harness.mts'
import { startRemakePlanHarness } from '../../api/test/support/remake-plan-http-harness.mts'
import { fixturePath } from '../../api/test/support/hypit-fixtures.mts'
import { openBoard } from './support/hypit-board.mts'
import type { Harness } from './support/qa-ica-browser.mts'

function record(input: unknown) {
  assert.ok(input && typeof input === 'object' && !Array.isArray(input))
  return input as Record<string, unknown>
}
const out = resolve('.cache/ic-build-live/out')
const digest = (buf: Buffer) => createHash('sha256').update(buf)
const button = (page: Page, name: string) => page.getByTestId('hypit-build').getByRole('button', { name })
function pin() {
  const dirs = readdirSync(tmpdir()).filter((n) => n.startsWith('optisensus-tls-'))
  assert.equal(dirs.length, 1)
  const cert = new X509Certificate(readFileSync(resolve(tmpdir(), dirs[0]!, 'localhost.crt')))
  return digest(cert.publicKey.export({ type: 'spki', format: 'der' })).digest('base64')
}
async function restart(h: Harness, port: number, enabled: boolean) {
  const origin = 'http://127.0.0.1:' + port
  await h.restart({
    OPTISENSUS_PUBLIC_WEB_URL: origin,
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    ...(enabled
      ? { OPTISENSUS_HYPIT_LICENSE: 'internal-synthetic', OPTISENSUS_HYPIT_PRICE: 'internal-no-charge' }
      : {}),
  })
  return startOnPort(port, {
    cwd: resolve('apps/web'),
    args: [resolve('apps/web/scripts/start.mts')],
    env: () => ({
      PATH: process.env.PATH,
      HOME: '/tmp',
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      OPTISENSUS_WEB_PORT: String(port),
      OPTISENSUS_API_BASE_URL: h.base,
      OPTISENSUS_PUBLIC_WEB_URL: origin,
    }),
    health: () => origin + '/api/health',
    label: 'IC-013 live Web',
  })
}
async function observe(page: Page, origin: string) {
  const audit = { submits: 0, transfers: 0, blocked: 0, gets: 0 }
  await page.routeWebSocket(/^wss?:/u, async (socket) => {
    audit.blocked++
    await socket.close()
  })
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url())
    if (u.origin === origin) return route.continue()
    if (
      u.protocol === 'https:' &&
      u.hostname === '127.0.0.1' &&
      u.pathname.startsWith('/v1/cos/grants/') &&
      route.request().method() === 'GET'
    ) {
      audit.gets++
      return route.continue()
    }
    audit.blocked++
    return route.abort()
  })
  page.on('response', (res) => {
    const u = new URL(res.url())
    if (u.pathname.includes('/hypit/builds')) {
      const path = u.pathname.split('/hypit/builds')[1]
      const method = res.request().method()
      if (!path && method === 'POST') audit.submits++
      if (path?.endsWith('/transfer')) audit.transfers++
      console.log('BFF', method, path || 'root', res.status(), res.headers()['cache-control'])
    }
    if (u.pathname.startsWith('/v1/cos/grants/'))
      console.log(
        'MP002',
        res.status(),
        res.headers()['content-type'],
        res.headers()['access-control-allow-origin'] ?? 'no CORS',
      )
  })
  page.on('console', (m) => {
    if (m.text().includes('CORS policy')) console.log('Chromium CORS denied')
  })
  return audit
}
async function checked(page: Page, h: Harness, origin: string) {
  const board = await openBoard(page, h, origin)
  const { field, ask, grant, project } = board
  const base =
    origin +
    '/api/workbench/workspaces/' +
    encodeURIComponent(board.workspace) +
    '/workbenches/ic/projects/' +
    encodeURIComponent(project) +
    '/hypit/builds'
  const paths: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/hypit/builds')) paths.push(req.url())
  })
  await field('grant-tool-hypit_build_svml').check()
  const grantId = await grant()
  const files = Object.fromEntries(
    ['one-clip.svml', 'recipes.svs'].map((n) => [
      n,
      readFileSync(fixturePath('project/' + n), 'utf8').replace('duration="5s"', 'duration="1s"'),
    ]),
  )
  await ask('hypit_build_svml', { checkOnly: true, entryFile: 'one-clip.svml', files }, '校验河畔短片')
  await field('media-project').selectOption(project)
  await field('media-image').selectOption('image')
  await field('media-confirm').click()
  await expect(field('media-result')).toContainText('校验通过')
  const card = field('hypit-build')
  const draft = record((await clickReceipt(page, '预检构建', 200)).draft)
  assert.equal(draft.blockedCode, 'HYPIT_LICENSE_BLOCKED')
  assert.equal(draft.canSubmit, false)
  await expect(card.getByRole('alert')).toContainText('许可未就绪')
  await expect(button(page, '确认构建')).toBeDisabled()
  await card.screenshot({ path: resolve(out, 'blocked.png') })
  console.log('license blocked')
  return { ...board, grantId, card, base, paths }
}
async function clickReceipt(page: Page, label: string, expected: number) {
  const response = page.waitForResponse(
    (r) => r.url().includes('/hypit/builds') && r.request().method() === 'POST',
  )
  await button(page, label).click()
  const res = await response
  assert.equal(res.status(), expected)
  assert.match(res.headers()['cache-control'] ?? '', /no-store/u)
  const data = record(await res.json())
  assert.equal(data.status, 'ok')
  return data
}
async function render(page: Page, board: Awaited<ReturnType<typeof checked>>) {
  await board.reopen()
  const draft = record((await clickReceipt(page, '预检构建', 200)).draft)
  assert.equal(draft.canSubmit, true)
  assert.deepEqual([draft.width, draft.height, draft.frameRate, draft.frameCount], [720, 1280, 30, 30])
  await board.card.screenshot({ path: resolve(out, 'ready.png') })
  const run = record((await clickReceipt(page, '确认构建', 202)).run)
  assert.ok(typeof run.runId === 'string' && run.runId.length > 0)
  assert.equal(run.runId, draft.draftId)
  await expect(async () => {
    await button(page, '刷新原单').click()
    await expect(button(page, '下载 MP4')).toBeVisible({ timeout: 1600 })
  }).toPass({ timeout: 145000, intervals: [1500, 3000, 5000] })
  console.log('published', run.runId)
  return run.runId
}
async function download(page: Page, board: Awaited<ReturnType<typeof checked>>, id: string) {
  await board.reopen()
  await button(page, '最近构建').click()
  const response = page.waitForResponse((r) => r.url().endsWith('/hypit/builds/' + id))
  const item = button(page, '发布成功')
  await expect(item).toContainText('画布 v1')
  await expect(board.card).not.toContainText(id)
  await item.click()
  const run = record(record(await (await response).json()).run)
  assert.equal(run.runId, id)
  const output = record(run.output)
  assert.ok(typeof output.bytes === 'number' && output.bytes > 0)
  assert.equal(run.state, 'succeeded')
  assert.equal(run.attempt, 1)
  await expect(button(page, '下载 MP4')).toBeEnabled()
  await expect(board.card).not.toContainText(id)
  await board.card.screenshot({ path: resolve(out, 'published.png') })
  const edge = page
    .waitForResponse((r) => new URL(r.url()).pathname.startsWith('/v1/cos/grants/'))
    .catch(() => undefined)
  const saved = page.waitForEvent('download', { timeout: 12000 }).catch(() => undefined)
  const grant = record((await clickReceipt(page, '下载 MP4', 200)).grant)
  assert.ok(typeof grant.url === 'string' && typeof grant.expiresAt === 'string')
  assert.equal(new URL(grant.url).protocol, 'https:')
  assert.equal(grant.versionId, output.versionId)
  assert.equal(grant.purpose, 'transfer')
  assert.equal(grant.method, 'GET')
  assert.ok(Date.parse(grant.expiresAt) > Date.now())
  const [file, media] = await Promise.all([saved, edge])
  if (!file) await board.card.screenshot({ path: resolve(out, 'failed.png') })
  assert.ok(media, '未获浏览器可读的 MP-002 回执')
  assert.ok(media.url() === grant.url)
  await checkResponse(media, page, output.bytes)
  assert.ok(file, 'Chromium 未收到 MP4')
  assert.equal(file.suggestedFilename(), output.fileName)
  await file.saveAs(resolve(out, 'published.mp4'))
  const bytes = readFileSync(resolve(out, 'published.mp4'))
  assert.equal(bytes.length, output.bytes)
  assert.equal(digest(bytes).digest('hex'), output.sha256)
  console.log('download', bytes.length, output.sha256)
  probe()
  await page.getByTestId('assistant-tab-grant').click()
  await board.field('grant-revoke-' + board.grantId).click()
  await expect(board.card).toHaveCount(0)
}
async function checkResponse(media: Response, page: Page, size: number) {
  const headers = await media.allHeaders()
  assert.equal(media.status(), 200)
  assert.equal(headers['content-type'], 'video/mp4')
  assert.equal(Number(headers['content-length']), size)
  assert.equal(headers['cache-control'], 'no-store')
  const origin = new URL(page.url()).origin
  assert.notEqual(new URL(media.url()).origin, origin)
  assert.ok(['*', origin].includes(headers['access-control-allow-origin'] ?? ''))
  const request = await media.request().allHeaders()
  assert.equal(request.origin, origin)
  for (const name of ['cookie', 'referer', 'authorization']) assert.ok(!request[name])
  console.log('MP002 no-store; cross-origin; no cookie, referrer or authorization')
}
function probe() {
  const bytes = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height,nb_frames,avg_frame_rate:format=duration',
      '-of',
      'json',
      resolve(out, 'published.mp4'),
    ],
    { timeout: 6000 },
  )
  const data = record(JSON.parse(bytes.toString()))
  assert.ok(Array.isArray(data.streams))
  const streams: unknown[] = data.streams
  const v = record(streams[0])
  const a = record(streams[1])
  assert.deepEqual(
    [
      v.codec_name,
      v.width,
      v.height,
      v.nb_frames,
      v.avg_frame_rate,
      a.codec_name,
      Number(record(data.format).duration),
    ],
    ['h264', 720, 1280, '30', '30/1', 'aac', 1],
  )
  console.log('verified H.264/AAC 720x1280 30fps 30 frames 1s')
}
async function run(h: Harness, page: Page) {
  const port = await freePort()
  const origin = 'http://127.0.0.1:' + port
  const audit = await observe(page, origin)
  let web = await restart(h, port, false)
  try {
    const board = await checked(page, h, origin)
    assert.equal(audit.submits, 0)
    await web.stop()
    web = await restart(h, port, true)
    const id = await render(page, board)
    assert.equal(audit.transfers, 0)
    await web.stop()
    web = await restart(h, port, true)
    await download(page, board, id)
    const { paths, base } = board
    assert.ok(paths.every((p) => p === base || p.startsWith(base + '/') || p.startsWith(base + '?')))
    assert.ok(paths.includes(base + '?canvasId=' + encodeURIComponent(board.canvas.id)))
    assert.ok(paths.includes(base + '/' + id + '/transfer'))
    assert.equal(paths.filter((p) => p === base + '/prepare').length, 2)
    assert.equal(h.platform.requests.filter((r) => r.pathname.endsWith('/write-grants')).length, 1)
    assert.deepEqual(audit, { submits: 1, transfers: 1, blocked: 0, gets: 1 })
    console.log('PASS', audit)
  } finally {
    await web.stop()
  }
}
async function main() {
  assert.equal(process.platform, 'linux')
  assert.match(process.env.TEST_NAME ?? '', /^iclive-[a-f0-9-]{36}$/u)
  const h = await startRemakePlanHarness({ storageCors: process.env.MP_CORS === '1' })
  try {
    const browser = await chromium.launch({ args: ['--ignore-certificate-errors-spki-list=' + pin()] })
    try {
      const page = await browser.newPage({
        serviceWorkers: 'block',
        viewport: { width: 1440, height: 1050 },
        locale: 'zh-CN',
      })
      page.setDefaultTimeout(12000)
      await run(h, page)
    } finally {
      await browser.close()
    }
  } finally {
    await h.close()
  }
}
test('IC-013 正式画布、BFF 与 Linux 沙箱发布、重启、跨源取回和撤权', { timeout: 214000 }, main)
