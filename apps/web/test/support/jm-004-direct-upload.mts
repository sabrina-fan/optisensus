import { expect, type Page } from '@playwright/test'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'

const platform = 'https://jm004.test'
const bucket = 'https://jm004-1250000000.cos.ap-shanghai.myqcloud.com'
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST,PUT,OPTIONS',
  'access-control-allow-headers': 'content-type,x-cos-forbid-overwrite',
}

function target(part: number, parentExpiry: number) {
  const until = Math.floor(parentExpiry / 1000)
  const from = Math.min(Math.floor(Date.now() / 1000), until - 1)
  const time = from + ';' + until
  const query = new URLSearchParams({
    'q-sign-algorithm': 'sha1',
    'q-ak': 'synthetic',
    'q-sign-time': time,
    'q-key-time': time,
    'q-header-list': 'content-length;content-type;host;x-cos-forbid-overwrite',
    'q-signature': 'a'.repeat(40),
    'x-cos-security-token': 'synthetic',
  })
  return {
    url: bucket + '/test/' + part + '?' + query,
    headers: { 'content-type': 'video/mp4', 'x-cos-forbid-overwrite': 'true' },
    method: 'PUT',
    expiresAt: new Date(until * 1000).toISOString(),
  }
}

type BenchmarkState = { events: string[]; proxy: string; parentExpiry: number; interrupted: boolean }

async function installUploadApiRoute(page: Page, services: NarrationWebServices, state: BenchmarkState) {
  await page.route(/\/benchmark\/uploads(?:\/[^/]+\/(?:grant|complete))?$/u, async (route) => {
    const path = new URL(route.request().url()).pathname
    const action = path.split('/').at(-1)!
    state.events.push(action)
    if (action === 'complete') return route.continue()
    const response = await route.fetch({ maxRedirects: 0 })
    if (!response.ok()) return route.fulfill({ response })
    const json = (await response.json()) as {
      upload: {
        uploadId: string
        uploadGrant: { url: string; expiresAt: string }
        uploadedParts: { partNumber: number }[]
      }
    }
    const { upload } = json
    if (action === 'grant') {
      expect(path.endsWith('/' + upload.uploadId + '/grant')).toBe(true)
      expect(upload.uploadedParts.map((p) => p.partNumber)).toEqual([1])
    }
    state.proxy = upload.uploadGrant.url
    state.parentExpiry = Date.parse(upload.uploadGrant.expiresAt)
    expect(new URL(state.proxy).origin).toBe(services.assetsBase)
    upload.uploadGrant.url = platform + '/v1/cos/grants/sample?sig=synthetic&transport=cos-direct-v1'
    await route.fulfill({ response, json })
  })
}

async function installPlatformRoute(page: Page, state: BenchmarkState) {
  await page.route(platform + '/**', async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const query = new URL(req.url()).searchParams
    const partNumber = Number(query.get('partNumber'))
    if (query.get('action') === 'prepare') {
      state.events.push('prepare' + partNumber)
      if (partNumber === 2 && !state.interrupted) {
        state.interrupted = true
        return route.fulfill({ status: 503, headers, json: { code: 'COS_UNAVAILABLE' } })
      }
      return route.fulfill({ headers, json: { direct: target(partNumber, state.parentExpiry) } })
    }
    const { sha256, byteSize } = req.postDataJSON() as { sha256: string; byteSize: number }
    return route.fulfill({ headers, json: { partNumber, sha256, byteSize } })
  })
}

async function installBucketRoute(page: Page, state: BenchmarkState) {
  await page.route(bucket + '/**', async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const part = new URL(req.url()).pathname.split('/').at(-1)!
    state.events.push('put' + part)
    const response = await fetch(state.proxy + '&partNumber=' + part, {
      method: 'PUT',
      headers: { 'content-type': 'video/mp4' },
      body: new Uint8Array(req.postDataBuffer()!),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    expect(response.status).toBe(200)
    await route.fulfill({ status: 200, headers })
  })
}

// 业务 API 负责创建、续签和完成，浏览器的 COS 请求只写入本次隔离的存储替身。
export async function benchmarkNetwork(page: Page, services: NarrationWebServices) {
  const state: BenchmarkState = { events: [], proxy: '', parentExpiry: 0, interrupted: false }
  await installUploadApiRoute(page, services, state)
  await installPlatformRoute(page, state)
  await installBucketRoute(page, state)
  return state.events
}
