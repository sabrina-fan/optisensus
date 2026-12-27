import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { expect, type Page, type Request, type Route } from '@playwright/test'
import { syntheticClip } from '../../../api/test/support/jm-014-composition-media.mts'

type Scenario = 'ok' | 'conflict' | 'prepare-denied' | 'put-denied' | 'confirm-mismatch'

type DirectNetwork = {
  start: (scenario: Scenario) => void
  events: string[]
  putStatuses: number[]
}

type DirectState = {
  scenario: Scenario
  events: string[]
  putStatuses: number[]
  count: number
  originalGrant: string
  parentUrl: string
  parentExpiry: number
  targetUrl: string
  digest: string
  contentType: string
  bytes: Buffer
}

const platformOrigin = 'https://platform.test'
const bucketOrigin = 'https://ui006-1250000000.cos.ap-shanghai.myqcloud.com'
const directSecret = 'private-synthetic-direct-address'
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
  'access-control-allow-headers': 'content-type,x-cos-forbid-overwrite',
  'access-control-max-age': '0',
}

function uploadEvent(request: Request): string | undefined {
  const url = new URL(request.url())
  if (!url.pathname.includes('/jm/library/') || !url.pathname.includes('/uploads')) return undefined
  const tail = url.pathname.split('/').at(-1)
  if (tail === 'uploads') return 'create'
  if (tail === 'grant' || tail === 'complete') return tail
  return undefined
}

function directTarget(grantId: string, contentType: string, parentExpiry: number) {
  const now = Math.floor(Date.now() / 1000)
  const start = now - 1
  const end = Math.min(now + 20, Math.floor(parentExpiry / 1000) - 1)
  expect(end).toBeGreaterThan(now)
  expect(end - start).toBeLessThanOrEqual(60)
  const expiresAt = new Date(end * 1000).toISOString()
  const query = new URLSearchParams({
    'q-sign-algorithm': 'sha1',
    'q-ak': 'AKIDui006synthetic',
    'q-sign-time': `${start};${end}`,
    'q-key-time': `${start};${end}`,
    'q-header-list': 'content-length;content-type;host;x-cos-forbid-overwrite',
    'q-url-param-list': '',
    'q-signature': 'b'.repeat(40),
    'x-cos-security-token': 'ui006-synthetic-token',
  })
  return {
    url: `${bucketOrigin}/tmp/${grantId}/part-1?${query}`,
    method: 'PUT',
    expiresAt,
    headers: { 'content-type': contentType, 'x-cos-forbid-overwrite': 'true' },
  }
}

async function preflight(route: Route) {
  await route.fulfill({ status: 204, headers: cors })
}

async function rewriteCreate(route: Route, state: DirectState) {
  const response = await route.fetch({ maxRedirects: 0 })
  if (!response.ok()) return route.fulfill({ response })
  const json = (await response.json()) as {
    upload: { uploadGrant: { url: string; method: string; expiresAt?: string } }
  }
  state.originalGrant = json.upload.uploadGrant.url
  const grantId = 'ui006_direct_' + ++state.count
  state.parentExpiry = Date.now() + 30_000
  state.parentUrl = `${platformOrigin}/v1/cos/grants/${grantId}?sig=${grantId}&transport=cos-direct-v1`
  json.upload.uploadGrant = {
    method: 'PUT',
    url: state.parentUrl,
    expiresAt: new Date(state.parentExpiry).toISOString(),
  }
  return route.fulfill({ response, json })
}

async function checkParent(request: Request, url: URL, state: DirectState, action: string) {
  const headers = await request.allHeaders()
  expect(request.method()).toBe('POST')
  expect(url.href).toBe(state.parentUrl + '&partNumber=1&action=' + action)
  expect(headers['content-type']).toBe('application/json')
  expect(headers.cookie).toBeUndefined()
  expect(headers.referer).toBeUndefined()
  expect(headers['x-upload-client']).toBeUndefined()
  expect(request.postDataJSON()).toEqual({
    sha256: state.digest,
    byteSize: state.bytes.length,
    contentType: state.contentType,
  })
}

async function handleParent(route: Route, state: DirectState) {
  const request = route.request()
  if (request.method() === 'OPTIONS') return preflight(route)
  const url = new URL(request.url())
  const grantId = url.pathname.split('/').at(-1) ?? ''
  const action = url.searchParams.get('action') ?? ''
  expect(['prepare', 'confirm']).toContain(action)
  await checkParent(request, url, state, action)
  state.events.push(action)
  if (action === 'confirm') {
    return route.fulfill({
      status: 200,
      headers: cors,
      json: {
        partNumber: 1,
        byteSize: state.bytes.length,
        sha256: state.scenario === 'confirm-mismatch' ? '0'.repeat(64) : state.digest,
      },
    })
  }
  if (state.scenario === 'prepare-denied') {
    return route.fulfill({
      status: 403,
      headers: cors,
      json: {
        code: 'GRANT_REVOKED',
        message: directSecret + ' ' + state.parentUrl,
        retryable: false,
      },
    })
  }
  const direct = directTarget(grantId, state.contentType, state.parentExpiry)
  state.targetUrl = direct.url
  return route.fulfill({ status: 200, headers: cors, json: { direct } })
}

async function checkPut(request: Request, state: DirectState) {
  expect(request.method()).toBe('PUT')
  expect(request.url()).toBe(state.targetUrl)
  const headers = await request.allHeaders()
  expect(headers['content-type']).toBe(state.contentType)
  expect(headers['x-cos-forbid-overwrite']).toBe('true')
  expect(headers.cookie).toBeUndefined()
  expect(headers.referer).toBeUndefined()
  expect(headers.authorization).toBeUndefined()
  expect(headers['x-upload-client']).toBeUndefined()
  const body = request.postDataBuffer()
  expect(body).not.toBeNull()
  expect(Buffer.compare(body!, state.bytes)).toBe(0)
  return body!
}

async function handleBucket(route: Route, state: DirectState) {
  const request = route.request()
  if (request.method() === 'OPTIONS') return preflight(route)
  state.events.push('put')
  const body = await checkPut(request, state)
  if (state.scenario === 'put-denied') {
    state.putStatuses.push(403)
    return route.fulfill({
      status: 403,
      headers: cors,
      json: { code: 'GRANT_REVOKED', message: directSecret + ' ' + state.targetUrl, retryable: false },
    })
  }
  const forwarded = await fetch(state.originalGrant + '&partNumber=1', {
    method: 'PUT',
    headers: { 'content-type': state.contentType },
    body: body as unknown as BodyInit,
  })
  expect(forwarded.status).toBe(200)
  const status = state.scenario === 'conflict' ? 412 : 200
  state.putStatuses.push(status)
  return route.fulfill({ status, headers: cors })
}

async function installDirectNetwork(page: Page, contentType: string, bytes: Buffer): Promise<DirectNetwork> {
  const state: DirectState = {
    scenario: 'ok',
    events: [],
    putStatuses: [],
    count: 0,
    originalGrant: '',
    parentUrl: '',
    parentExpiry: 0,
    targetUrl: '',
    digest: createHash('sha256').update(bytes).digest('hex'),
    contentType,
    bytes,
  }
  page.on('request', (request) => {
    const event = uploadEvent(request)
    if (event) state.events.push(event)
  })
  await page.route(/\/jm\/library\/[^/]+\/uploads$/u, (route) => rewriteCreate(route, state))
  await page.route(`${platformOrigin}/**`, (route) => handleParent(route, state))
  await page.route(bucketOrigin + '/**', (route) => handleBucket(route, state))
  return {
    events: state.events,
    putStatuses: state.putStatuses,
    start(next) {
      state.scenario = next
      state.events.length = 0
      state.putStatuses.length = 0
    },
  }
}

async function openLibrary(page: Page, name: string) {
  await page.getByRole('button', { name: '管理人物与音色' }).click()
  const dialog = page.getByRole('dialog', { name: '人物与音色素材库' })
  await dialog.getByLabel('新素材名称').fill(name)
  await dialog.getByRole('button', { name: '创建素材' }).click()
  await expect(dialog.getByLabel('管理素材')).toHaveValue(/.+/u)
  return dialog
}

export async function verifyBrowserDirectUpload(page: Page, dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  const dialog = await openLibrary(page, '官方 COS 直传素材')
  const clip = syntheticClip({ color: 'blue', seconds: 4 })
  const network = await installDirectNetwork(page, 'video/mp4', clip)
  await dialog.getByLabel('人物文件').setInputFiles({
    name: '人物直传.mp4',
    mimeType: 'video/mp4',
    buffer: clip,
  })
  network.start('ok')
  await dialog.getByRole('button', { name: '上传人物' }).click()
  await expect(dialog.getByRole('button', { name: '预览人物' })).toBeEnabled()
  expect(network.events).toEqual(['create', 'prepare', 'put', 'confirm', 'complete'])
  expect(network.putStatuses).toEqual([200])
  await expect(dialog.getByRole('button', { name: '上传人物' })).toBeDisabled()
  expect(await dialog.innerText()).not.toMatch(
    /q-signature|q-key-time|q-sign-time|cos-direct-v1|platform\.test|sig=/u,
  )
  await dialog.getByRole('button', { name: '预览人物' }).click()
  const video = dialog.locator('video')
  await expect(video).toBeVisible()
  await expect
    .poll(() => video.evaluate((node) => (node instanceof HTMLVideoElement ? node.videoWidth : 0)))
    .toBeGreaterThan(0)
  await dialog.getByLabel('音色文件').setInputFiles({
    name: '音色冲突核验.mp4',
    mimeType: 'video/mp4',
    buffer: clip,
  })
  network.start('conflict')
  await dialog.getByRole('button', { name: '上传音色' }).click()
  await expect(dialog.getByRole('button', { name: '预览音色' })).toBeEnabled()
  expect(network.events).toEqual(['create', 'prepare', 'put', 'confirm', 'complete'])
  expect(network.putStatuses).toEqual([412])
  await page.screenshot({ path: dir + '/direct-upload.png', animations: 'disabled' })
}

export async function verifyBrowserDirectUploadFailures(page: Page, dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  const dialog = await openLibrary(page, '官方 COS 直传失败素材')
  const clip = syntheticClip({ color: 'green', seconds: 4 })
  const network = await installDirectNetwork(page, 'video/mp4', clip)
  await dialog.getByLabel('人物文件').setInputFiles({
    name: '人物失败.mp4',
    mimeType: 'video/mp4',
    buffer: clip,
  })
  const upload = dialog.getByRole('button', { name: '上传人物' })
  const preview = dialog.getByRole('button', { name: '预览人物' })
  for (const [scenario, expected, message] of [
    ['prepare-denied', ['create', 'prepare'], /撤销|权限/u],
    ['put-denied', ['create', 'prepare', 'put'], /撤销|权限/u],
    ['confirm-mismatch', ['create', 'prepare', 'put', 'confirm'], /核验/u],
  ] as const) {
    network.start(scenario)
    await upload.click()
    await expect.poll(() => network.events).toEqual([...expected])
    const alert = dialog.getByRole('alert')
    await expect(alert).toBeVisible()
    expect(message.test(await alert.innerText()), scenario).toBe(true)
    expect(await dialog.innerText()).not.toMatch(
      /private-synthetic|q-signature|q-key-time|q-sign-time|cos-direct-v1|platform\.test|sig=/u,
    )
    await expect(upload).toBeEnabled()
    await expect(preview).toBeDisabled()
  }
  await page.screenshot({ path: dir + '/direct-upload-denied.png', animations: 'disabled' })
}
