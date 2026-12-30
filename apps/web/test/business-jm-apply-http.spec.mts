import { fileURLToPath } from 'node:url'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { build } from 'vite'
import { narrationTasksPath } from '../lib/narration-client.ts'
import type { JmTask } from '../lib/narration-types.ts'
import { blockExternal } from './support/identity-web-support.mts'
import { createLibrary } from './support/jm-001-narration-web-fixtures.mts'
import { expectNotice, loginNarration } from './support/jm-001-narration-web-flow.mts'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { createSegmentReviewTask, taskItem } from './support/jm-013-segment-review-web-flow.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

type Jm = typeof import('../lib/business-api/jm.ts')
type HtmlWindow = Window & { jm: Jm; api: ReturnType<Jm['narration']['createNarrationApi']> }
type Services = Awaited<ReturnType<typeof startNarrationWebServices>>
type Host = {
  services: Services
  page: Page
  context: BrowserContext
  html: Page
  other: string
  id: string
  url: string
  applyUrl: string
  writes: unknown[]
  blocked: string[]
}

async function openHtml(page: Page, origin: string, workspaceId: string, projectId: string) {
  const entry = fileURLToPath(new URL('../lib/business-api/jm.ts', import.meta.url))
  const output = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, name: 'jm', formats: ['iife'] } },
  })
  const bundle = (Array.isArray(output) ? output : [output])
    .flatMap((result) => ('output' in result ? result.output : []))
    .find((item) => item.type === 'chunk' && item.isEntry)
  if (bundle?.type !== 'chunk') throw new Error('缺少 JM 浏览器入口')
  // 仅提供独立 HTML 宿主页，所有业务请求都经过正式同源代理。
  const url = origin + '/jm-apply-test.html'
  await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto(url)
  await page.addScriptTag({ content: bundle.code })
  await page.evaluate(
    ({ workspaceId, projectId }) => {
      const host = window as unknown as HtmlWindow
      host.api = host.jm.narration.createNarrationApi(workspaceId, projectId)
    },
    { workspaceId, projectId },
  )
}

async function prepareHost(page: Page, context: BrowserContext, services: Services): Promise<Host> {
  const { webBase, workspaceId, projectId } = services
  const blocked: string[] = []
  await blockExternal(page, webBase, blocked, [services.assetsBase])
  const other = await createLibrary(services.apiBase, services.ownerCookie, workspaceId, {
    name: '另一组口播素材',
    validUntil: null,
  })
  const id = await createSegmentReviewTask(services, {
    name: '双窗套用素材',
    segments: ['清晨出发。', '傍晚回家。'],
  })
  const url = webBase + narrationTasksPath(workspaceId, projectId) + '/' + id
  const applyUrl = url + '/apply-library'
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  const html = await context.newPage()
  await openHtml(html, webBase, workspaceId, projectId)
  const writes: unknown[] = []
  context.on('request', (request) => {
    if (request.url() === applyUrl && request.method() === 'POST') writes.push(request.postDataJSON())
  })
  return { services, page, context, html, other, id, url, applyUrl, writes, blocked }
}

async function readTask(host: Host) {
  const [response, task] = await Promise.all([
    host.html.waitForResponse((r) => r.url() === host.url && r.request().method() === 'GET', {
      timeout: 15000,
    }),
    host.html.evaluate((id) => (window as unknown as HtmlWindow).api.task(id), host.id),
  ])
  expect(response.status()).toBe(200)
  expect(await response.json()).toMatchObject({ task: { id: host.id, version: task.version } })
  return task
}

async function openBoth(host: Host) {
  const [opened, initial] = await Promise.all([
    clickAndAwait(host.page, taskItem(host.page, host.id), 'GET', '/tasks/' + host.id, 200),
    readTask(host),
  ])
  const { version } = initial
  expect(Number.isSafeInteger(version)).toBe(true)
  expect(version).toBeGreaterThan(0)
  expect(await opened.json()).toMatchObject({ task: { id: host.id, version } })
  await expect(host.page.getByTestId('narration-task-version')).toHaveText('v' + version)
  await host.page.getByTestId('narration-library-select').selectOption(host.other)
  return initial
}

function applyInHtml(host: Host, task: JmTask, libraryId: string) {
  return host.html.evaluate(
    async ({ task, libraryId }) => {
      try {
        return await (window as unknown as HtmlWindow).api.apply(task, libraryId)
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && 'status' in error)) throw error
        return { code: error.code, status: error.status, message: error.message }
      }
    },
    { task, libraryId },
  )
}

function assertWinner(host: Host, initial: JmTask, winner: unknown, held: number) {
  const { authorizedLibraryId, assets } = host.services
  expect(winner).toMatchObject({
    version: initial.version + 1,
    libraryId: authorizedLibraryId,
    media: {
      person: { sourceLibraryId: authorizedLibraryId },
      voice: { sourceLibraryId: authorizedLibraryId },
    },
    script: initial.script,
    speed: initial.speed,
    budget: initial.budget,
    segments: initial.segments,
  })
  expect(assets.holdEvents).toHaveLength(held + 2)
}

async function assertBrowserConflicts(host: Host, initial: JmTask) {
  const { page, services, other } = host
  const button = page.getByTestId('narration-apply-library')
  const conflict = await clickAndAwait(page, button, 'POST', '/apply-library', 409)
  expect(await conflict.json()).toMatchObject({ code: 'JM_TASK_CONFLICT' })
  await expectNotice(page, 'error', '请刷新任务')
  await expect(button).toBeEnabled()
  await expect(page.getByTestId('narration-library-select')).toHaveValue(other)
  await services.screenshot(page, 'conflict.png')
  expect(await applyInHtml(host, initial, other)).toMatchObject({
    status: 409,
    code: 'JM_TASK_CONFLICT',
    message: expect.stringContaining('刷新'),
  })
  expect(await applyInHtml(host, { ...initial, version: 0 }, other)).toMatchObject({
    status: 0,
    code: 'JM_TASK_VERSION_INVALID',
  })
}

function postApply(host: Host, data: { libraryId: string; expectedVersion?: unknown }, cookie?: string) {
  return host.context.request.post(host.applyUrl, {
    headers: { Origin: host.services.webBase, ...(cookie ? { Cookie: cookie } : {}) },
    data,
  })
}

async function assertRejectedRequests(host: Host, version: number) {
  const { services, other } = host
  for (const expectedVersion of [0, -1, 1.5, String(version + 1), null, true, Number.MAX_SAFE_INTEGER + 1]) {
    const invalid = await postApply(host, { libraryId: other, expectedVersion })
    expect(invalid.status()).toBe(400)
    expect(await invalid.json()).toMatchObject({ code: 'INVALID_JM_INPUT' })
  }
  const denied = await postApply(
    host,
    { libraryId: other, expectedVersion: version + 1 },
    services.viewerCookie,
  )
  expect(denied.status()).toBe(403)
  expect(await denied.json()).toMatchObject({ code: 'ROLE_FORBIDDEN' })
  const expired = await postApply(host, {
    libraryId: services.expiredLibraryId,
    expectedVersion: version + 1,
  })
  expect(expired.status()).toBe(403)
  expect(await expired.json()).toMatchObject({ code: 'JM_AUTHORIZATION_EXPIRED' })
}

async function assertPersisted(host: Host, initial: JmTask, winner: unknown, held: number) {
  const { services, other, writes } = host
  expect(await readTask(host)).toEqual(winner)
  expect(services.assets.holdEvents).toHaveLength(held + 2)
  // 两个客户端都不得在冲突后降级为无版本写入。
  expect(writes).toEqual([
    { libraryId: services.authorizedLibraryId, expectedVersion: initial.version },
    { libraryId: other, expectedVersion: initial.version },
    { libraryId: other, expectedVersion: initial.version },
  ])
}

async function assertLegacy(host: Host, initial: JmTask) {
  const { other } = host
  const legacy = await postApply(host, { libraryId: other })
  expect(legacy.status()).toBe(200)
  expect(await readTask(host)).toMatchObject({
    version: initial.version + 2,
    libraryId: other,
    media: { person: { sourceLibraryId: other }, voice: { sourceLibraryId: other } },
    script: initial.script,
    speed: initial.speed,
    budget: initial.budget,
    segments: initial.segments,
  })
  expect(host.blocked).toEqual([])
}

test('JM-002 独立 HTML 和 React 同版套用，冲突、非法版本与越权均不覆盖素材', async ({ page, context }) => {
  const services = await startNarrationWebServices({
    batch: 'jmapply',
    screenshotDir: '.cache/jm-002-apply',
  })
  try {
    const host = await prepareHost(page, context, services)
    const initial = await openBoth(host)
    const held = services.assets.holdEvents.length
    const winner = await applyInHtml(host, initial, services.authorizedLibraryId)
    assertWinner(host, initial, winner, held)
    await assertBrowserConflicts(host, initial)
    await assertRejectedRequests(host, initial.version)
    await assertPersisted(host, initial, winner, held)
    await assertLegacy(host, initial)
  } finally {
    await services.close()
  }
})
