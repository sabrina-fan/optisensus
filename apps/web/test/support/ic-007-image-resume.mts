import assert from 'node:assert/strict'
import { asRecord } from '../../lib/identity-client.ts'
import { test, expect, type Page, type Route } from '@playwright/test'
import {
  blockLocal,
  loginImageUser,
  openImageWorkbench,
  SYNTHETIC_PNG,
  submitAsyncTask,
  waitImageWorkbenchReady,
} from './ic-007-image-flow.mts'
import { acceptInvitation, createSessionAccount, inviteMember } from './permissions-web-api.mts'
import { IC007_PROFILES, projectAssetCount, type ImageCreationRuntime } from './ic-007-image-runtime.mts'

const platform = 'https://ic007.test'
const bucket = 'https://ic007-1234567890.cos.ap-beijing.myqcloud.com'
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST,PUT,OPTIONS',
  'access-control-allow-headers': 'content-type,x-cos-forbid-overwrite',
}
const picture = {
  name: '续传.png',
  mimeType: 'image/png',
  buffer: Buffer.concat([SYNTHETIC_PNG, Buffer.alloc(4096)]),
}

function target(part: number) {
  const now = Math.floor(Date.now() / 1000)
  const times = [now, now + 15].join(';')
  const query = new URLSearchParams({
    'q-sign-time': times,
    'q-key-time': times,
    'q-ak': 'synthetic',
    'q-header-list': 'content-length;content-type;host;x-cos-forbid-overwrite',
    'q-sign-algorithm': 'sha1',
    'q-signature': 'a'.repeat(40),
    'x-cos-security-token': 'synthetic',
  })
  return {
    method: 'PUT',
    url: bucket + '/' + part + '?' + query,
    expiresAt: new Date((now + 15) * 1000).toISOString(),
    headers: { 'content-type': 'image/png', 'x-cos-forbid-overwrite': 'true' },
  }
}

type Mode =
  | 'interrupt'
  | 'resume'
  | 'denied'
  | 'proxy'
  | 'mismatch'
  | 'expired'
  | 'wrong-id'
  | 'closed'
  | 'unknown'
async function rejectGrant(route: Route, mode: Mode, cookie: string) {
  if (mode === 'denied') {
    const response = await route.fetch({ maxRedirects: 0, headers: { cookie } })
    expect(response.status()).toBe(403)
    return route.fulfill({ response })
  }
  if (mode === 'closed') return route.fulfill({ status: 409, json: { code: 'ASSET_UPLOAD_EXPIRED' } })
  return route.abort('timedout')
}

function simulateGrant(payload: unknown, mode: Mode) {
  const json = asRecord(payload)
  const upload = asRecord(json?.upload)
  const grant = asRecord(upload?.uploadGrant)
  assert.ok(json && upload && grant)
  const id = upload.uploadId
  assert.ok(typeof id === 'string')
  assert.ok(typeof grant.url === 'string')
  const local = new URL(grant.url)
  if (mode !== 'proxy') grant.url = platform + '/v1/cos/grants/ic007?sig=synthetic&transport=cos-direct-v1'
  if (mode === 'mismatch') {
    assert.ok(Array.isArray(upload.uploadedParts))
    const first = asRecord(upload.uploadedParts[0])
    assert.ok(first)
    first.sha256 = '0'.repeat(64)
  }
  if (mode === 'expired') grant.expiresAt = new Date(0).toISOString()
  if (mode === 'wrong-id') upload.uploadId = 'upl_other'
  return { json, id, local }
}

function network(runtime: ImageCreationRuntime) {
  const events: string[] = []
  const ids: string[] = []
  let local: URL
  const state = { mode: 'interrupt' as Mode, events, ids }
  async function business(route: Route) {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/complete')) {
      events.push('complete')
      return route.fallback()
    }
    const renew = path.endsWith('/grant')
    events.push(renew ? 'grant' : 'create')
    if (renew) expect(path).toContain('/' + ids.at(-1) + '/grant')
    if (renew && ['denied', 'closed', 'unknown'].includes(state.mode))
      return rejectGrant(route, state.mode, runtime.viewer.cookie)
    const response = await route.fetch({ maxRedirects: 0 })
    expect(response.status()).toBe(renew ? 200 : 201)
    const simulated = simulateGrant(await response.json(), state.mode)
    if (renew) expect(simulated.id).toBe(ids.at(-1))
    else ids.push(simulated.id)
    local = simulated.local
    expect([runtime.services.assets.url, runtime.services.platformUrl]).toContain(local.origin)
    return route.fulfill({ response, json: simulated.json })
  }
  return { state, business, storage: storageRoute(state, () => local) }
}

function storageRoute(state: { events: string[]; mode: Mode }, grant: () => URL) {
  const { events } = state
  return async function storage(route: Route) {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const url = new URL(req.url())
    if (url.origin === bucket) {
      const part = url.pathname.slice(1)
      events.push('put' + part)
      const to = new URL(grant())
      to.searchParams.set('partNumber', part)
      const response = await fetch(to, {
        method: 'PUT',
        body: new Uint8Array(req.postDataBuffer()!),
        headers: { 'content-type': 'image/png' },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      })
      expect(response.status).toBe(200)
      return route.fulfill({ headers, status: 200 })
    }
    const n = Number(url.searchParams.get('partNumber'))
    const action = url.searchParams.get('action')
    events.push(action + n.toString())
    if (action === 'prepare' && n === 2 && state.mode === 'interrupt') return route.abort()
    const json =
      action === 'prepare' ? { direct: target(n) } : { ...asRecord(req.postDataJSON()), partNumber: n }
    return route.fulfill({ headers, json })
  }
}

async function interrupt(page: Page, runtime: ImageCreationRuntime) {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const { state, business, storage } = network(runtime)
  await page.route(runtime.services.webBase + '/api/workbench/**/assets/uploads{,/**}', business)
  await page.route(platform + '/**', storage)
  await page.route(bucket + '/**', storage)
  const input = page.getByTestId('image-reference-file-input')
  const status = page.getByTestId('image-upload-status')
  await input.setInputFiles(picture)
  await expect(status).toHaveAttribute('data-state', 'error')
  expect(state.events).toEqual(['create', 'prepare1', 'put1', 'confirm1', 'prepare2'])
  await expect(status).toContainText('重新选择原图')
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toMatch(
    /cos-direct-v1|sig=|ic007\.test|q-signature/u,
  )
  state.events.length = 0
  return { state, blocked, input, status }
}

async function resumeReference(page: Page, runtime: ImageCreationRuntime) {
  const count = await projectAssetCount(runtime)
  const { state, blocked, input, status } = await interrupt(page, runtime)
  await page.reload({ waitUntil: 'networkidle' })
  await waitImageWorkbenchReady(page, runtime)
  expect(state.events).toEqual([])
  state.mode = 'resume'
  await input.setInputFiles(picture)
  await expect(status).toHaveAttribute('data-state', 'success')
  expect(state.events).toEqual(['grant', 'prepare2', 'put2', 'confirm2', 'complete'])
  expect(await projectAssetCount(runtime)).toBe(count + 1)
  await expect(page.getByTestId('image-reference-item')).toHaveCount(1)
  state.events.length = 0
  state.mode = 'interrupt'
  await input.setInputFiles(picture)
  await expect(status).toHaveAttribute('data-state', 'error')
  expect(state.events[0]).toBe('create')
  expect(blocked).toEqual([])
}

async function rejectRenewal(page: Page, runtime: ImageCreationRuntime) {
  const { state, blocked, input, status } = await interrupt(page, runtime)
  await page.route('**/api/auth/get-session', (route) => route.fulfill({ status: 401, json: {} }), {
    times: 1,
  })
  await input.setInputFiles(picture)
  await expect(status).toContainText('重新登录')
  expect(state.events).toEqual([])
  for (const [mode, code] of [
    ['denied', '权限'],
    ['unknown', '重新选择'],
    ['expired', '授权'],
    ['proxy', '不符'],
    ['wrong-id', '不符'],
    ['mismatch', '分片'],
    ['closed', '重新选择原图开始新上传'],
  ] as const) {
    state.mode = mode
    await input.setInputFiles(picture)
    await expect(status).toContainText(code)
    await expect(input).toBeEnabled()
    expect(state.events.splice(0)).toEqual(['grant'])
    await expect(page.getByTestId('image-reference-item')).toHaveCount(0)
  }
  state.mode = 'interrupt'
  await input.setInputFiles(picture)
  await expect(status).toHaveAttribute('data-state', 'error')
  await expect(input).toBeEnabled()
  expect(state.events[0]).toBe('create')
  expect(blocked).toEqual([])
}

async function distinctContext(page: Page, runtime: ImageCreationRuntime) {
  const { state, blocked, input, status } = await interrupt(page, runtime)
  const fresh = async (file = picture) => {
    await input.setInputFiles(file)
    await expect(input).toBeEnabled()
    await expect(status).toHaveAttribute('data-state', 'error')
    expect(state.events.splice(0)).toEqual(['create', 'prepare1', 'put1', 'confirm1', 'prepare2'])
  }
  const changed = Buffer.from(picture.buffer)
  changed[changed.length - 1] = 1
  await fresh({ ...picture, buffer: changed })
  await fresh()
  await submitAsyncTask(page, {
    prompt: '合成参考图任务隔离',
    profileKey: IC007_PROFILES.async,
    countInput: '1',
  })
  await fresh()
  await page.getByTestId('image-project-select').selectOption(runtime.otherProjectId)
  await expect(page.getByTestId('image-project-select')).toHaveValue(runtime.otherProjectId)
  await fresh()
  const base = runtime.services.apiBase
  const member = await createSessionAccount(base, 'ic007-resume@example.test', '合成参考图成员')
  const invitation = await inviteMember(
    base,
    runtime.owner.cookie,
    runtime.workspaceId,
    member.email,
    'member',
  )
  await acceptInvitation(base, member.cookie, invitation)
  await page.context().clearCookies()
  const [name, ...value] = member.cookie.split('=')
  await page.context().addCookies([{ name: name!, value: value.join('='), url: runtime.services.webBase }])
  await page.reload({ waitUntil: 'networkidle' })
  const project = page.getByTestId('image-project-select')
  await expect(project).toHaveValue(runtime.projectId)
  await expect(page.getByTestId('image-task-item')).toHaveCount(0)
  await expect(page.getByTestId('image-task-empty')).toBeVisible()
  expect(state.events).toEqual([])
  await project.selectOption(runtime.otherProjectId)
  await expect(page.getByTestId('image-project-select')).toHaveValue(runtime.otherProjectId)
  await expect(input).toBeEnabled()
  await fresh()
  expect(blocked).toEqual([])
}

async function delayedIdentity(page: Page, runtime: ImageCreationRuntime) {
  const { state, blocked, input, status } = await interrupt(page, runtime)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let calls = 0
  await page.route('**/api/auth/get-session', async (route) => {
    calls++
    await gate
    await route.continue()
  })
  const project = page.getByTestId('image-project-select')
  const identity = page.waitForResponse('**/api/auth/get-session')
  try {
    await input.setInputFiles(picture)
    await expect(input).toBeDisabled()
    await expect(project).toBeDisabled()
    await input.setInputFiles(picture)
    await expect.poll(() => calls).toBe(1)
    await project.evaluate((element: HTMLSelectElement, id) => {
      element.value = id
      element.dispatchEvent(new Event('change', { bubbles: true }))
    }, runtime.otherProjectId)
    await expect(project).toHaveValue(runtime.otherProjectId)
  } finally {
    release()
  }
  await (await identity).finished()
  await page.waitForLoadState('networkidle')
  await expect(status).toHaveAttribute('data-state', 'idle')
  await expect(input).toBeEnabled()
  expect(calls).toBe(1)
  expect(state.events).toEqual([])
  expect(blocked).toEqual([])
}

export function registerImageResumeTests(getRuntime: () => ImageCreationRuntime) {
  test('IC-007 直传中断后身份请求期间防连点和项目切换迟到', async ({ page }) =>
    delayedIdentity(page, getRuntime()))
  test('IC-007 直传中断刷新后仅在重选原图时续签补缺片', async ({ page }) =>
    resumeReference(page, getRuntime()))
  test('IC-007 直传中断后只读、过期、降级、错会话和错摘要均不重投', async ({ page }) =>
    rejectRenewal(page, getRuntime()))
  test('IC-007 直传中断后同名异图、换任务、换项目和换人均隔离', async ({ page }) =>
    distinctContext(page, getRuntime()))
}
