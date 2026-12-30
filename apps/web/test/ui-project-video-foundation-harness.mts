import { expect, type Page, type Route } from '@playwright/test'
import { resolve } from 'node:path'
import { parseVideoTasks, serializeVideoTasks, videoAccountTasksKey } from '../lib/video-generation-tasks.ts'
import type { VideoTaskRecord } from '../lib/video-generation-types.ts'
import {
  assetsPayload,
  bodyOf,
  capabilitiesPayload,
  grantPayload,
  harnessDir,
  json,
  origin,
  preflightPayload,
  promptsPayload,
  quotePayload,
  resultPayload,
  textOf,
  type FixtureHandlers,
  type RequestContext,
  type Scope,
  type Stub,
  type Traffic,
} from './ui-project-video-foundation-fixtures.mts'

type ParsedRequest = { context: RequestContext; parts: string[]; tail: string }

type ApiCall = ParsedRequest & {
  route: Route
  traffic: Traffic
  handlers: FixtureHandlers
}

function createTraffic(): Traffic {
  return {
    capabilities: [],
    assets: [],
    preflights: [],
    quotes: [],
    submits: [],
    orders: [],
    collects: [],
    recovers: [],
    readGrants: [],
    media: [],
    blocked: [],
    downloads: 0,
  }
}

type RecordedLog = 'capabilities' | 'assets' | 'preflights' | 'quotes' | 'submits' | 'orders' | 'collects'

type RecordedRoute = {
  log?: RecordedLog
  handler: Exclude<keyof FixtureHandlers, 'historyRoute'>
  fallback: Stub
}

function submitSucceeded(): unknown {
  return resultPayload({ status: 'succeeded', invocationId: 'inv-submit' })
}

function noOrders(): unknown {
  return { status: 'ok', orders: [] }
}

function pendingCollect(context: RequestContext): unknown {
  return resultPayload({ status: 'pending', invocationId: textOf(context.body.invocationId, 'inv') })
}

const recordedRoutes: Record<string, RecordedRoute> = {
  'models/capabilities': { log: 'capabilities', handler: 'capabilities', fallback: capabilitiesPayload },
  'models/system-prompts': { handler: 'systemPrompts', fallback: promptsPayload },
  assets: { log: 'assets', handler: 'assets', fallback: assetsPayload },
  'models/generate/preflight': { log: 'preflights', handler: 'preflight', fallback: preflightPayload },
  'models/generate/video/quote': { log: 'quotes', handler: 'quote', fallback: quotePayload },
  'models/generate': { log: 'submits', handler: 'submit', fallback: submitSucceeded },
  'models/generate/video/orders': { log: 'orders', handler: 'orders', fallback: noOrders },
  'models/generate/video/collect': { log: 'collects', handler: 'collect', fallback: pendingCollect },
}

async function recordedRoute(call: ApiCall, recorded: RecordedRoute): Promise<void> {
  if (recorded.log) call.traffic[recorded.log].push(call.context)
  const reply = call.handlers[recorded.handler] ?? recorded.fallback
  return json(call.route, await reply(call.context))
}

async function recoverRoute({ route, context, handlers, traffic }: ApiCall) {
  traffic.recovers.push(context)
  const recovered = await (
    handlers.recover ?? (() => ({ code: 'VIDEO_ORDER_NOT_FOUND', message: '未找到本项目的视频原单' }))
  )(context)
  const status = typeof recovered === 'object' && recovered !== null && 'code' in recovered ? 404 : 200
  return route.fulfill({ status, json: recovered })
}

async function readGrantRoute({ route, context, handlers, traffic, parts }: ApiCall): Promise<void> {
  traffic.readGrants.push(context)
  const handler =
    handlers.readGrant ??
    (() =>
      grantPayload({
        purpose: textOf(context.body.purpose, 'preview'),
        versionId: parts[11] ?? '',
        url: '/media/default.mp4',
      }))
  return json(route, await handler(context))
}

async function serveHarnessStatic(route: Route, url: URL, traffic: Traffic): Promise<void | false> {
  const path = url.pathname
  if (path === '/') return route.fulfill({ path: resolve(harnessDir, 'dist/index.html') })
  if (/^\/assets\/[\w.-]+$/u.test(path)) return route.fulfill({ path: resolve(harnessDir, 'dist' + path) })
  if (path === '/favicon.ico') return route.fulfill({ status: 404, body: '' })
  if (!path.startsWith('/media/')) return false
  traffic.media.push(path)
  return route.fulfill({ status: 200, contentType: 'video/mp4', body: Buffer.from('合成视频') })
}

function parseApiRequest(route: Route, url: URL): ParsedRequest | null {
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] !== 'api' || parts[1] !== 'workbench' || parts[2] !== 'workspaces') return null
  const projectId = parts[6] === 'projects' ? parts[7] : undefined
  const context: RequestContext = {
    workspaceId: parts[3] ?? '',
    ...(projectId ? { projectId } : {}),
    workbench: parts[5] === 'cy' ? 'cy' : 'ic',
    body: bodyOf(route),
    url,
  }
  return { context, parts, tail: parts.slice(projectId ? 8 : 6).join('/') }
}

const accounts = new WeakMap<Page, string>()
async function serveHistory(route: Route, url: URL, handlers: FixtureHandlers) {
  if (url.pathname.includes('/generation-history') || url.pathname === '/api/workbench') {
    if (handlers.historyRoute) return handlers.historyRoute(route, url)
    if (url.pathname === '/api/workbench')
      return json(route, {
        status: 'ok',
        user: { id: accounts.get(route.request().frame().page()) ?? 'account-a' },
      })
    if (url.pathname.endsWith('/visibility')) return json(route, { status: 'ok', excludedIds: [] })
    return json(route, { status: 'ok', items: [], canManage: false, nextCursor: null })
  }
  if (url.pathname.endsWith('/projects'))
    return json(route, {
      status: 'ok',
      projects: [{ id: 'p-a', name: '合成项目', canWrite: true, updatedAt: '2026-12-01T00:00:00Z' }],
    })
  return false
}

async function handleHarnessRequest(route: Route, traffic: Traffic, handlers: FixtureHandlers) {
  const url = new URL(route.request().url())
  if (url.origin !== origin) {
    traffic.blocked.push(url.origin)
    return route.abort()
  }
  if ((await serveHarnessStatic(route, url, traffic)) !== false) return
  if ((await serveHistory(route, url, handlers)) !== false) return
  const parsed = parseApiRequest(route, url)
  if (!parsed) {
    traffic.blocked.push(url.pathname)
    return route.abort()
  }
  const call: ApiCall = { ...parsed, route, traffic, handlers }
  const recorded = recordedRoutes[parsed.tail]
  if (recorded) return recordedRoute(call, recorded)
  if (parsed.tail === 'models/generate/video/recover') return recoverRoute(call)
  if (parsed.parts[8] === 'assets' && parsed.parts[10] === 'versions' && parsed.parts[12] === 'read-grants')
    return readGrantRoute(call)
  traffic.blocked.push(url.pathname)
  return route.abort()
}

export async function setupHarness(
  page: Page,
  handlers: FixtureHandlers = {},
  kind: 'image' | 'video' = 'video',
) {
  const traffic = createTraffic()
  page.on('download', () => {
    traffic.downloads += 1
  })
  await page.route('**/*', (route) => handleHarnessRequest(route, traffic, handlers))
  await page.goto(kind === 'image' ? origin + '/?image' : origin)
  await page.waitForFunction(() => Boolean((window as never as { __videoHarness?: unknown }).__videoHarness))
  return traffic
}

export async function seedTasks(
  page: Page,
  workspaceId: string,
  projectId: string,
  tasks: VideoTaskRecord[],
) {
  const key = videoAccountTasksKey('account-a', workspaceId, 'ic', projectId)
  await page.addInitScript(({ storageKey, value }) => localStorage.setItem(storageKey, value), {
    storageKey: key,
    value: serializeVideoTasks(tasks),
  })
}

export async function storedTasks(page: Page, workspaceId: string, projectId: string) {
  const raw = await page.evaluate(
    (key) => localStorage.getItem(key),
    videoAccountTasksKey('account-a', workspaceId, 'ic', projectId),
  )
  return parseVideoTasks(raw)
}

export async function setScope(page: Page, patch: Partial<Scope>) {
  if (patch.storageScope) accounts.set(page, patch.storageScope)
  await page.evaluate((next) => {
    ;(
      window as never as { __videoHarness: { setScope: (value: Partial<Scope>) => void } }
    ).__videoHarness.setScope(next)
  }, patch)
}

export async function expectModel(page: Page, label: string) {
  await expect(page.getByTestId('video-model-select').locator('option:checked')).toContainText(label)
  await expect(page.getByTestId('video-param-prompt')).toBeEnabled()
}

export async function openVideo(page: Page, label = '合成模型 ws-a') {
  await expectModel(page, label)
  const resolution = page.getByTestId('video-resolution')
  if ((await resolution.count()) > 0) await resolution.selectOption('480p')
}
