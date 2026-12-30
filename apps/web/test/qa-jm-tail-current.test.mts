import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { setTimeout as waitUntilExpiry } from 'node:timers/promises'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium, expect, type Page } from '@playwright/test'
import { startOnPort } from '../../../tools/dev/services-harness.mts'
import { FULL_SERVICE_SCOPE } from '../../../tools/dev/integration/identity-token.mts'
import { buildWebEnv } from '../../../tools/dev/integration/service-env.mts'
import { startQaLoadEnvironment } from '../../api/test/support/qa-load-environment.mts'
import { seededOpeningId } from '../../api/test/support/qa-load-pricing.mts'
import { identity } from '../../api/test/support/qa-cny-runtime.mts'
import { createNamedProject } from '../../api/test/support/projects-http-flow.mts'
import { createTask, jmSend, jmTaskPath, taskOf } from '../../api/test/support/jm-http-flow.mts'
import { sha256Hex } from '../../api/test/support/assets-http-flow.mts'
import { rotatedClip } from '../../api/test/support/qa-runtime-jm-media.mts'
import { previewOf } from '../../api/test/support/jm-011-recovery-fixtures.mts'
import { narration, verifyRemake, upload } from '../../api/test/qa-frame-pair-remake.mts'
import { deferred } from '../../api/test/support/worker-platform-proxy.mts'
import { login } from './support/qa-ica-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { webDir, webEntry } from './support/identity-fixtures.mts'
import { revokeEntitlement } from '../../api/test/support/permissions-http-flow.mts'
import { taskItem } from './support/jm-013-segment-review-web-flow.mts'

async function environment(t: TestContext) {
  assert.ok(process.env.OPTISENSUS_RUNTIME_ROOT)
  const env = await startQaLoadEnvironment({
    businessEnv: { OPTISENSUS_SERVICE_JWT_SCOPE: FULL_SERVICE_SCOPE },
    platformEnv: {
      PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
      PLATFORM_STORAGE_UPLOAD_SESSION_TTL_MS: '3000',
      PLATFORM_STORAGE_UPLOAD_GRANT_TTL_MS: '2000',
    },
  })
  t.after(async () => {
    await env.dispose()
    assert.equal(existsSync(env.workspace), false)
    t.diagnostic('已回收 ' + env.runId)
  })
  return env
}

async function setup(t: TestContext) {
  const env = await environment(t)
  const { context } = env
  const { ports, databaseName } = context.state
  const origin = 'http://127.0.0.1:' + ports.web
  const web = await startOnPort(ports.web, {
    cwd: webDir,
    args: [webEntry],
    env: () => ({ ...process.env, ...buildWebEnv({ ...context, ports, databaseName }) }),
    health: () => origin + '/api/health',
    label: 'JM 手动换片',
  })
  t.after(() => web.stop())
  return { env, origin }
}

async function seed(t: TestContext) {
  const { env, origin } = await setup(t)
  const { ctx } = env
  const group = await identity(env, 'jm')
  const project = await createNamedProject(ctx, group, '首段取帧')
  const segments = [
    { text: '今天介绍这座花园里的春天。', duration: 5 },
    { text: '接下来一起看看园里的花。', duration: 5 },
  ]
  const make = async (name: string) =>
    taskOf(
      await createTask(ctx, group, project, {
        name,
        kind: 'narration',
        script: segments.map((s) => s.text).join('\n'),
        segments,
        scene: '花园',
        speed: 4,
        budget: 1000,
      }),
    )
  const task = await make('春日花园')
  const other = await make('另一段风景')
  const path = jmTaskPath(group, project.id) + '/' + task.id
  const post = (suffix: string, body: unknown) => jmSend(ctx, group, 'POST', path + suffix, body)
  const video = rotatedClip(90)
  const add = async () => {
    let expiry = 0
    const id = await upload(
      async (suffix, body) => {
        const ticket = await post(suffix, body)
        expiry = Date.parse((ticket.body as { upload: { expiresAt: string } }).upload.expiresAt)
        return ticket
      },
      '/segments/0',
      video,
    )
    const result = await post('/segments/0/uploads/' + id + '/complete', { sha256: sha256Hex(video) })
    assert.equal(result.status, 201, result.text)
    return expiry
  }
  const expiresAt = await add()
  const current = async () => taskOf(await jmSend(ctx, group, 'GET', path), 200)
  const expectedVersion = (await current()).version
  const invalid = await post('/first-segment/complete', {
    expectedVersion,
    segmentVersionId: 'jmv_missing',
    sha256: sha256Hex(video),
  })
  assert.equal(invalid.status, 409, invalid.text)
  assert.equal((await current()).version, expectedVersion)
  return { task, other, add, current, post, group, project, env, origin, expiresAt }
}

async function browserSetup(t: TestContext) {
  const { task, other, add, current, post, group, project, env, origin, expiresAt } = await seed(t)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 1000, height: 850 },
    ignoreHTTPSErrors: true,
    serviceWorkers: 'block',
  })
  const blocked: string[] = []
  await blockExternal(page, origin, blocked, [env.gateway.url])
  await login(page, origin, group.account.cookie)
  const url = origin + '/workbench/jm/projects/' + project.id + '/narration?workspaceId=' + group.workspaceId
  const open = async (version: number) => {
    await page.goto(url)
    await taskItem(page, task.id).click({ timeout: 10000 })
    await expect(page.getByTestId('segment-active-version-0')).toContainText('当前版本 v' + version)
  }
  await waitUntilExpiry(Math.max(0, expiresAt - Date.now() + 1))
  assert.ok(Date.now() >= expiresAt)
  const bind = page.getByRole('button', { name: '绑定当前首段并提取尾帧' })
  const notice = page.getByTestId('segment-review-notice')
  const frame = page.getByTestId('narration-tail-frame-image')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') writes.push(new URL(r.url()).pathname)
  })
  const rows = () => env.runtimeDb.executionRows(group.namespace)
  const revoke = () => revokeEntitlement(env.ctx, group.account.cookie, group.workspaceId, 'jm')
  return { page, open, bind, notice, frame, blocked, add, current, post, other, writes, rows, revoke, env }
}

type Scenario = Awaited<ReturnType<typeof browserSetup>>
const complete = '/first-segment/complete'
const tail = '/tail-frame'

async function capture(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '复核片段', exact: true }).click()
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    const button = page.getByRole('button', { name: '绑定当前首段并提取尾帧' })
    await button.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await expect(button).toBeInViewport({ ratio: 1 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.screenshot({
      path: resolve(import.meta.dirname, '../../../.cache/jm-tail-web/' + colorScheme + '.png'),
      animations: 'disabled',
    })
  }
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1000, height: 850 })
}

async function bindCurrent(s: Scenario) {
  const { page, open, bind, notice, frame, current, post, writes, rows } = s
  await open(1)
  await expect(bind).toBeEnabled()
  const request = page.waitForRequest((r) => r.url().endsWith(complete))
  await bind.evaluate((b: HTMLButtonElement) => {
    b.click()
    b.click()
  })
  const body = (await request).postDataJSON() as Record<string, unknown>
  assert.deepEqual(Object.keys(body).sort(), ['expectedVersion', 'segmentVersionId', 'sha256'])
  await expect(notice).toContainText('已绑定首段 v1', { timeout: 15000 })
  await expect(frame).toBeVisible({ timeout: 15000 })
  await frame.evaluate(async (node) => {
    await (node as HTMLImageElement).decode()
  })
  assert.equal(await frame.evaluate((node) => (node as HTMLImageElement).naturalWidth), 720)
  await expect(bind).toBeEnabled()
  const before = (await current()).version
  await bind.click()
  await expect(notice).toContainText('已复用尾帧')
  await expect(bind).toBeEnabled()
  assert.equal((await current()).version, before)
  assert.equal((await rows()).length, 1)
  assert.equal(writes.filter((x) => x.endsWith(complete)).length, 2)
  assert.equal(writes.filter((x) => x.endsWith(tail)).length, 2)
  const wrong = await post(complete, { ...body, expectedVersion: before, sha256: '0'.repeat(64) })
  assert.equal(wrong.status, 409)
  const mixed = await post(complete, { ...body, expectedVersion: before, uploadId: 'mixed' })
  assert.equal(mixed.status, 400)
  return body
}

async function replace(s: Scenario, old: Record<string, unknown>) {
  const { page, add, post, current, bind, open, notice, rows } = s
  await add()
  const expectedVersion = (await current()).version
  assert.equal((await post(complete, { ...old, expectedVersion })).status, 409)
  const stale = page.waitForResponse((r) => r.url().endsWith(complete))
  await bind.click()
  assert.equal((await stale).status(), 409)
  await expect(notice).toHaveAttribute('data-tone', 'error')
  assert.equal((await rows()).length, 1)
  await open(2)
  await bind.click()
  await expect(notice).toContainText('已绑定首段 v2，已提取 PNG 尾帧')
  await expect(bind).toBeEnabled()
  assert.equal((await rows()).length, 2)
  await capture(page)
}

async function delayed(s: Scenario) {
  const { page, bind, other, writes } = s
  const release = deferred()
  const received = deferred()
  const start = writes.length
  await page.route(
    '**' + complete,
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0 })
      received.resolve()
      await release.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const done = page.waitForResponse((r) => r.url().endsWith(complete))
  await bind.click()
  await received.promise
  try {
    await taskItem(page, other.id).click()
    await expect(page.getByTestId('narration-task-name')).toHaveValue(other.name)
  } finally {
    release.resolve()
  }
  await (await done).finished()
  await expect(page.getByTestId('segment-versions-empty-0')).toBeVisible()
  assert.equal(writes.slice(start).filter((x) => x.endsWith(tail)).length, 0)
}

async function revoked(s: Scenario) {
  const { page, bind, revoke, rows, open } = s
  await s.add()
  await open(3)
  await page.route(
    '**' + tail,
    async (route) => {
      await revoke()
      await route.continue()
    },
    { times: 1 },
  )
  const denied = page.waitForResponse((r) => r.url().endsWith(tail))
  await bind.click()
  assert.equal((await denied).status(), 403)
  await expect(page.getByRole('alert').filter({ hasText: '无法访问此项目' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重新检查权限' })).toBeFocused()
  await expect(page.getByTestId('narration-task-name')).toHaveCount(0)
  await expect(bind).toHaveCount(0)
  assert.equal((await rows()).length, 2)
}

test('JM-006 手动换片后从当前首段取帧', async (t) => {
  const s = await browserSetup(t)
  const old = await bindCurrent(s)
  await replace(s, old)
  await delayed(s)
  await revoked(s)
  assert.equal(s.env.provider.stats().modelSubmitCount, 0)
  assert.deepEqual(
    s.writes.filter((x) => x.endsWith('/uploads') || x.includes('/generation/')),
    [],
  )
  assert.deepEqual(s.blocked, [])
})

test('JM-012 换版后直接绑定首段，二段重做预览恢复可用且不发单', async (t) => {
  const { env, origin } = await setup(t)
  const { ctx, simulator } = env
  const group = await identity(env, 'jm')
  const project = await createNamedProject(ctx, group, '口播二段重做')
  const entitlementId = seededOpeningId(env.context, group)
  const base = { ctx, group, project, simulator, entitlementId }
  const task = await narration(base)
  const path = jmTaskPath(group, project.id) + '/' + task.id
  const post = (suffix: string, body: unknown) => jmSend(ctx, group, 'POST', path + suffix, body)
  const video = rotatedClip(270)
  const uploadId = await upload(post, '/first-segment', video)
  const bound = taskOf(
    await post(complete, { expectedVersion: task.version, uploadId, sha256: sha256Hex(video) }),
    200,
  )
  assert.equal((await post(tail, { expectedVersion: bound.version })).status, 200)
  await verifyRemake(base, task.id, post, video)
  const preview = async () =>
    previewOf(await jmSend(ctx, group, 'GET', path + '/generation/remake-preview?segmentIndex=2'))
  const before = await preview()
  assert.equal(before.eligible, false)
  const submits = env.provider.stats().modelSubmitCount
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' })
  const blocked: string[] = []
  await blockExternal(page, origin, blocked, [env.gateway.url])
  await login(page, origin, group.account.cookie)
  await page.goto(
    origin + '/workbench/jm/projects/' + project.id + '/narration?workspaceId=' + group.workspaceId,
  )
  await taskItem(page, task.id).click()
  await page.getByRole('button', { name: '绑定当前首段并提取尾帧' }).click()
  await expect(page.getByTestId('segment-review-notice')).toContainText('已提取 PNG 尾帧', { timeout: 15000 })
  const after = await preview()
  assert.deepEqual(after.blockers, [])
  assert.equal(after.eligible, true)
  assert.deepEqual(after.otherSegments, before.otherSegments)
  assert.deepEqual(after.currentVersion, before.currentVersion)
  assert.equal(env.provider.stats().modelSubmitCount, submits)
  assert.deepEqual(blocked, [])
})
