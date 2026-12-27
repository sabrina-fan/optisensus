import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium, type Page, type Response } from '@playwright/test'
import { build } from 'vite'
import { sha256Hex, type UploadTicket } from './assets-http-flow.mts'
import type { CleanupStep } from './startup-cleanup.mts'

type Origins = { origin: string; bucket?: string }
type Grant = UploadTicket['uploadGrant']
type Client = Window & {
  engCos: { sendUploadPart(grant: Grant, part: number, type: string, data: Uint8Array): Promise<void> }
}

async function uploadScript({ origin, bucket }: Origins) {
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    define: {
      'process.env.NODE_ENV': '"test"',
      'process.env.NEXT_PUBLIC_PLATFORM_LOOPBACK_ORIGIN': JSON.stringify(origin),
      'process.env.NEXT_PUBLIC_COS_LOOPBACK_ORIGIN': JSON.stringify(bucket ?? ''),
    },
    build: {
      write: false,
      lib: {
        entry: resolve(import.meta.dirname, '../../../web/lib/upload-part.ts'),
        name: 'engCos',
        formats: ['iife'],
      },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  assert.ok(bundle && 'output' in bundle)
  const script = bundle.output.find((item) => item.type === 'chunk')
  assert.ok(script)
  return script.code
}

function fixtureHtml(direct: boolean) {
  const title = direct ? '浏览器直传 COS' : '中台代理上传'
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><title>ENG-COS</title>
  <style>body{font:15px system-ui;color:#183359;margin:24px}h1{font-size:18px}
  figure{display:flex;align-items:center;gap:22px;margin:12px 0;padding:12px;background:#eff5fc}
  figcaption{width:32px;font-weight:600}footer{color:#13643d;font-size:14px}</style>
  <body><h1>ENG-COS · ${title}</h1></body></html>`
}

// Playwright 的普通路由事件不包含 Chromium 自动发送的 OPTIONS。
async function observePreflights(page: Page, { origin, bucket }: Origins) {
  const network = await page.context().newCDPSession(page)
  const options = new Set<string>()
  const results: { status: number; allowOrigin: string | null; methods: string | null; headers: string[] }[] =
    []
  network.on('Network.requestWillBeSent', ({ requestId, request }) => {
    if (request.method === 'OPTIONS' && new URL(request.url).origin === bucket) options.add(requestId)
  })
  network.on('Network.responseReceived', ({ requestId, response }) => {
    if (!options.delete(requestId)) return
    const headers = new Headers(response.headers)
    results.push({
      status: response.status,
      allowOrigin: headers.get('access-control-allow-origin'),
      methods: headers.get('access-control-allow-methods'),
      headers: (headers.get('access-control-allow-headers') ?? '').toLowerCase().split(/,\s*/u).sort(),
    })
  })
  await network.send('Network.enable')
  return () => {
    const observed = results.splice(0)
    if (bucket) assert.ok(observed.length > 0, '浏览器必须向独立桶发送 OPTIONS 预检')
    for (const result of observed)
      assert.deepEqual(result, {
        status: 204,
        allowOrigin: origin,
        methods: 'PUT',
        headers: ['content-type', 'x-cos-forbid-overwrite'],
      })
    return observed.length
  }
}

export async function openFixture(cleanup: CleanupStep[], origins: Origins) {
  const { origin, bucket } = origins
  const browser = await chromium.launch()
  cleanup.push(() => browser.close())
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width: 540, height: 370 },
    deviceScaleFactor: 2,
  })
  const script = await uploadScript(origins)
  await page.route('**/*', (route) => {
    const target = new URL(route.request().url())
    if (target.origin !== origin && target.origin !== bucket) return route.abort()
    return route.continue()
  })
  // 实际导航让 Chromium 识别回环地址空间，保留真实跨域预检。
  const health = await page.goto(origin + '/health')
  assert.equal(health?.status(), 200)
  await page.setContent(fixtureHtml(Boolean(bucket)))
  await page.addScriptTag({ content: script })
  return { page, origin, bucket, confirmed: 0, checkPreflights: await observePreflights(page, origins) }
}
export type UploadBrowser = Awaited<ReturnType<typeof openFixture>>

async function send(page: Page, grant: Grant, part: number, bytes: Buffer) {
  return page.evaluate(
    async ({ grant, part, data }) => {
      try {
        await (window as unknown as Client).engCos.sendUploadPart(
          grant,
          part,
          'image/png',
          new Uint8Array(data),
        )
        return { status: 200, code: '' }
      } catch (error) {
        const failure = error as { status?: number; code?: string }
        return { status: failure.status, code: failure.code }
      }
    },
    { grant, part, data: [...bytes] },
  )
}

async function assertExchange(
  responses: Response[],
  browser: UploadBrowser,
  part: number,
  bytes: Buffer,
  status: number,
) {
  const { origin, bucket } = browser
  const observed = responses.map((response) => {
    const request = response.request()
    const target = new URL(response.url())
    return [request.method(), target.origin, target.searchParams.get('action'), response.status()]
  })
  if (!bucket) {
    assert.deepEqual(observed, [['PUT', origin, null, status]])
    return
  }
  const prepare = ['POST', origin, 'prepare', status === 403 ? 403 : 200]
  const expected =
    status === 403 ? [prepare] : [prepare, ['PUT', bucket, null, 200], ['POST', origin, 'confirm', status]]
  assert.deepEqual(observed, expected)
  for (const response of responses) {
    const request = response.request()
    const headers = await request.allHeaders()
    assert.equal(headers.authorization, undefined)
    assert.equal(headers.cookie, undefined)
    assert.equal(headers.referer, undefined)
    if (request.method() === 'PUT') {
      assert.equal(headers.origin, origin)
      assert.equal(response.headers()['access-control-allow-origin'], origin)
      assert.equal(headers['x-cos-forbid-overwrite'], 'true')
    } else {
      assert.equal(new URL(request.url()).searchParams.get('partNumber'), String(part))
      assert.deepEqual(request.postDataJSON(), {
        sha256: sha256Hex(bytes),
        byteSize: bytes.length,
        contentType: 'image/png',
      })
    }
  }
}

export async function put(browser: UploadBrowser, grant: Grant, part: number, bytes: Buffer, status = 200) {
  const { page, origin, bucket } = browser
  const target = new URL(grant.url)
  assert.equal(target.origin, origin)
  assert.equal(target.searchParams.get('transport'), bucket ? 'cos-direct-v1' : null)
  // 中台夹具冻结时钟，授权有效期十秒。过期测试只推进中台，确保请求到达服务端。
  if (bucket && status !== 403) await page.clock.setFixedTime(new Date(Date.parse(grant.expiresAt) - 5000))
  const responses: Response[] = []
  const record = (response: Response) => {
    if (['PUT', 'POST'].includes(response.request().method())) responses.push(response)
  }
  page.on('response', record)
  try {
    const result = await send(page, grant, part, bytes)
    assert.equal(result.status, status, result.code)
    if (status === 400) assert.equal(result.code, 'DIGEST_MISMATCH')
    await assertExchange(responses, browser, part, bytes, status)
    if (status === 200) browser.confirmed++
  } finally {
    page.off('response', record)
  }
}

export async function rejectCorruptPart(browser: UploadBrowser, grant: Grant, bytes: Buffer) {
  const { page, bucket } = browser
  assert.ok(bucket)
  // 只改变 PUT 的等长载荷，授权、预检、桶写入和确认均走真实回环服务。
  const outgoing = Buffer.from(bytes)
  outgoing[0] = outgoing[0]! ^ 1
  const match = (url: URL) => url.origin === bucket
  await page.route(match, (route) =>
    route.request().method() === 'PUT' ? route.continue({ postData: bytes }) : route.fallback(),
  )
  try {
    await put(browser, grant, 1, outgoing, 400)
  } finally {
    await page.unroute(match)
  }
}

export async function captureEvidence(
  browser: UploadBrowser,
  cleanedUploads: number,
  remaining: number,
  path: string,
) {
  const { page, confirmed } = browser
  await page.evaluate(
    ({ confirmed, cleanedUploads, remaining }) => {
      const footer = document.createElement('footer')
      footer.textContent =
        '分片确认 ' +
        confirmed +
        ' 次 · 回收中断会话 ' +
        cleanedUploads +
        ' 个 · 桶内剩余 ' +
        remaining +
        ' 个对象'
      document.body.append(footer)
    },
    { confirmed, cleanedUploads, remaining },
  )
  await page.screenshot({ path, fullPage: true, timeout: 10000 })
}
