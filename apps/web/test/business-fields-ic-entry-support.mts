import { once } from 'node:events'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { expect, type Page, type Route } from '@playwright/test'
import { build } from 'vite'
import type { CanvasProject } from '../lib/canvas-archive-types.ts'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'
import { archive, invocation, models, node, profile, root, time } from './business-ic-canvas-offline.mts'

export const vision = models + '/vision'
const text = {
  ...profile,
  purpose: 'text.generate',
  capabilities: ['text.generate', 'vision.analyze'],
}
export const config = {
  ...node,
  id: 'target',
  type: 'config',
  title: '反推提示词',
  ports: [
    { id: 'in', direction: 'input', mediaType: 'image' },
    { id: 'out', direction: 'output', mediaType: 'text' },
  ],
  metadata: { generationMode: 'text', prompt: '旧正文', composerContent: '旧稿 @[node:pic]' },
}

export type EntrySite = {
  origin: string
  html: string
  transfers: string[]
  close: () => Promise<void>
}

export type VisionBoardState = {
  current: CanvasProject
  system: string
  writes: unknown[][]
}

export type ConfigBoardState = { current: CanvasProject; writes: unknown[] }

export type StudioSession = {
  previews: string[]
  grants: string[]
  unexpected: string[]
  downloads: string[]
  catalogs: string[]
}

function savedCanvas(current: CanvasProject, body: unknown) {
  const request = asRecord(body)
  if (request?.expectedVersion !== current.version) throw Error('保存版本不匹配')
  const next = parseCanvas({ ...current, version: current.version + 1, document: request.document })
  if (!next) throw Error('画布文档无效')
  return next
}

function transferServer(transfers: string[]) {
  return createServer((req, res) => {
    if (req.url !== '/transfer') {
      res.writeHead(404).end()
      return
    }
    transfers.push(req.method ?? '')
    res
      .writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment' })
      .end('synthetic-v2')
  })
}

function offlineRouter() {
  return {
    name: 'offline-router',
    enforce: 'pre',
    resolveId(id: string) {
      return id === 'next/navigation.js' ? '\0offline-router' : null
    },
    load(id: string) {
      return id === '\0offline-router'
        ? 'export function useRouter(){return {push(){throw Error("意外导航")}}}'
        : null
    },
  }
}

async function entryHtml() {
  const entry = fileURLToPath(new URL('./business-fields-ic-entry.tsx', import.meta.url))
  const buildResult = await build({
    plugins: [offlineRouter()],
    configFile: false,
    envFile: false,
    logLevel: 'error',
    oxc: { jsx: { runtime: 'automatic' } },
    build: { write: false, rolldownOptions: { input: entry } },
  })
  const result = Array.isArray(buildResult) ? buildResult[0] : buildResult
  if (!result || !('output' in result)) throw Error('构建失败')
  const css = result.output
    .filter((item) => item.type === 'asset')
    .map((item) => item.source)
    .join('')
  return (
    '<meta charset="utf-8"><style>' +
    css +
    '</style><body><script type="module">' +
    result.output[0].code +
    '</script>'
  )
}

async function listen(server: ReturnType<typeof transferServer>) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('端口不可用')
  return 'http://127.0.0.1:' + address.port
}

export async function startEntrySite(): Promise<EntrySite> {
  const transfers: string[] = []
  const server = transferServer(transfers)
  const origin = await listen(server)
  return {
    origin,
    html: await entryHtml(),
    transfers,
    async close() {
      if (!server.listening) return
      server.close()
      await once(server, 'close')
    },
  }
}

export async function mountEntryPage(
  page: Page,
  site: EntrySite,
  url: string,
  handle: (route: Route, path: string) => Promise<void>,
) {
  page.on('pageerror', (error) => {
    throw error
  })
  await page.route('**/*', (route) => {
    const target = new URL(route.request().url())
    if (target.origin !== site.origin) return route.abort()
    if (target.pathname === url) return route.fulfill({ contentType: 'text/html', body: site.html })
    if (url === '/board' && target.pathname === archive + '/node-orders') {
      const request = route.request()
      expect(request.method()).toBe('POST')
      expect(request.postDataJSON()).toEqual({ action: 'resume' })
      return route.fulfill({ json: { status: 'ok', results: [], errors: [] } })
    }
    return handle(route, target.pathname + target.search)
  })
  await page.goto(site.origin + url)
}

function visionData(path: string) {
  return {
    replayed: path !== vision,
    invocation: {
      ...invocation,
      ...text,
      status: 'succeeded',
      output: { text: '合成的蓝色山峰' },
      completedAt: time,
    },
  }
}

function replyVision(route: Route, path: string, state: VisionBoardState, body: unknown) {
  const ok = (data: object) => route.fulfill({ json: { status: 'ok', ...data } })
  if (path === archive) return ok({ canvas: state.current })
  if (path === archive + '/document') {
    state.current = savedCanvas(state.current, body)
    return ok({ canvas: state.current })
  }
  if (path === '/api/auth/get-session') return ok({ user: { id: 'alice' } })
  if (path === root + '/models/system-prompts')
    return ok({
      systemPrompts: { text: state.system, image: '', video: '', workflow: '', workflowAgent: '' },
    })
  if (path === root + '/models/capabilities?purpose=text.generate') return ok({ profiles: [text] })
  if (path === vision || path === vision + '/recover') return ok(visionData(path))
  return route.abort()
}

export async function mountConfigBoard(page: Page, site: EntrySite, state: ConfigBoardState) {
  await mountEntryPage(page, site, '/board', async (route, path) => {
    const req = route.request()
    if (req.method() !== 'GET') state.writes.push([req.method(), path, req.postDataJSON()])
    if (path === archive + '/document') state.current = savedCanvas(state.current, req.postDataJSON())
    return route.fulfill({
      json: {
        status: 'ok',
        canvas: state.current,
        profiles: [text],
        systemPrompts: { text: '', image: '', video: '', workflow: '', workflowAgent: '' },
      },
    })
  })
}

export async function mountVisionBoard(page: Page, site: EntrySite, state: VisionBoardState) {
  await mountEntryPage(page, site, '/board', async (route, path) => {
    const req = route.request()
    const body: unknown = req.postData() ? req.postDataJSON() : null
    if (req.method() !== 'GET') state.writes.push([req.method(), path, body])
    return replyVision(route, path, state, body)
  })
}

function isStudioGrant(path: string, method: string) {
  return path === root + '/projects/p%2B1/assets/film/versions/v2/read-grants' && method === 'POST'
}

function replyStudioGrant(route: Route, site: EntrySite, session: StudioSession, rejectGrant: boolean) {
  const payload: unknown = route.request().postDataJSON()
  const purpose = asRecord(payload)?.purpose
  if (purpose !== 'preview' && purpose !== 'transfer') throw Error('非预期授权用途')
  const url = site.origin + '/' + purpose
  expect(payload).toEqual({ purpose })
  session.grants.push(purpose)
  return route.fulfill({
    json: {
      status: 'ok',
      grant: {
        purpose,
        versionId: rejectGrant && purpose === 'preview' ? 'v1' : 'v2',
        method: 'GET',
        expiresAt: rejectGrant && purpose === 'transfer' ? '2001-01-01T00:00:00Z' : '2099-01-01T00:00:00Z',
        url,
      },
    },
  })
}

function replyStudio(
  route: Route,
  path: string,
  site: EntrySite,
  session: StudioSession,
  rejectGrant: boolean,
) {
  const req = route.request()
  if (isStudioGrant(path, req.method())) return replyStudioGrant(route, site, session, rejectGrant)
  if (path.includes('/models/capabilities')) session.catalogs.push(path)
  if (path === '/transfer') return route.continue()
  if (path === '/preview') {
    session.previews.push(req.method())
    return route.fulfill({ contentType: 'video/mp4', body: 'preview' })
  }
  if (req.method() !== 'GET') {
    session.unexpected.push(path)
    return route.abort()
  }
  return route.fulfill({ json: { status: 'ok', assets: [], profiles: [], canvases: [], orders: [] } })
}

export async function mountStudio(page: Page, site: EntrySite, rejectGrant: boolean) {
  const result = {
    assetId: 'film',
    assetName: '成片',
    index: 0,
    version: { versionId: 'v2', fileName: 'film.mp4' },
  }
  await page.addInitScript(
    (stored) =>
      localStorage.setItem(
        'offline',
        JSON.stringify({
          task: {
            request: { purpose: 'video.generate', kind: 'video' },
            status: 'succeeded',
            result: stored,
          },
        }),
      ),
    result,
  )
  const session: StudioSession = { previews: [], grants: [], unexpected: [], downloads: [], catalogs: [] }
  page.on('download', (file) => session.downloads.push(file.url()))
  await mountEntryPage(page, site, '/studio', (route, path) =>
    replyStudio(route, path, site, session, rejectGrant),
  )
  return session
}
