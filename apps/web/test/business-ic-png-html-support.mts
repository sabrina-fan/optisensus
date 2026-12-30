import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Page, Route } from '@playwright/test'
import { build } from 'vite'
import type { CanvasDocument, CanvasNode, CanvasProject } from '../lib/canvas-archive-types.ts'
import { node, project } from './business-ic-canvas-offline.mts'

export const pngSite = 'https://ic.invalid'
export const pngTarget = { workspaceId: 'w:1', projectId: 'p:1' }
export const pngArchive = '/api/ic/canvas/w%3A1/canvases/c%3A1'
export const pngBoard: CanvasProject = { ...project, id: 'c:1' }

type PngItem = { nodeId: string; x: number; y: number; sha256: string }

export type PngScenario = {
  dirty: boolean
  source: CanvasNode
  canvas: CanvasProject
  snapshot: CanvasDocument
  saved: CanvasProject
  bytes: Buffer[]
  items: PngItem[]
  added: CanvasNode[]
  next: ReturnType<typeof nextCanvas>
  preview: string
  refs: string
}

type PngRouteState = { calls: unknown[]; uploads: Buffer[] }

export async function buildPngScripts() {
  const entry = fileURLToPath(new URL('../lib/business-api/ic.ts', import.meta.url))
  const output = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: { write: false, lib: { entry: { ic: entry }, formats: ['es'], fileName: () => 'ic.js' } },
  })
  const scripts = new Map<string, string>()
  for (const bundle of Array.isArray(output) ? output : [output]) {
    if (!('output' in bundle)) continue
    for (const item of bundle.output) if (item.type === 'chunk') scripts.set('/' + item.fileName, item.code)
  }
  return scripts
}

function pngItems(bytes: Buffer[]): PngItem[] {
  return bytes.map((data, i) => ({
    nodeId: 'tile' + i,
    x: 12 + i,
    y: -1.234568,
    sha256: createHash('sha256').update(data).digest('hex'),
  }))
}

function addedNodes(items: PngItem[]): CanvasNode[] {
  return items.map(({ nodeId, sha256, x, y }, i) => ({
    ...node,
    id: nodeId,
    position: { x, y },
    metadata: {
      storageKey: nodeId + '.png',
      sha256,
      assetReference: { assetId: 'asset' + i, versionId: 'v' + (7 + i) },
    },
  }))
}

function nextCanvas(
  saved: CanvasProject,
  snapshot: CanvasDocument,
  source: CanvasNode,
  added: CanvasNode[],
  bytes: Buffer[],
) {
  return {
    ...saved,
    version: saved.version + 1,
    document: {
      ...snapshot,
      nodes: [...snapshot.nodes, ...added],
      media: added.map(({ metadata }, i) => ({
        storageKey: String(metadata.storageKey),
        mimeType: 'image/png',
        bytes: bytes[i]!.length,
        sha256: String(metadata.sha256),
      })),
      edges: added.map((item) => ({
        id: 'link' + item.id,
        fromNodeId: source.id,
        toNodeId: item.id,
        fromPortId: 'out',
        toPortId: 'in',
      })),
    },
  }
}

export async function buildPngScenario(count: number): Promise<PngScenario> {
  const dirty = count === 2
  const source: CanvasNode = { ...node, title: '旧海岸' }
  const canvas: CanvasProject = {
    ...pngBoard,
    document: { ...pngBoard.document, nodes: [source] },
  }
  const snapshot: CanvasDocument = {
    ...canvas.document,
    nodes: [{ ...source, title: dirty ? '新海岸' : source.title }],
  }
  const saved: CanvasProject = { ...canvas, version: dirty ? 4 : 3, document: snapshot }
  const bytes = await Promise.all(
    [18, 19].slice(0, count).map((n) => readFile('public/ic-013/fixtures/cfr25-frame-' + n + '.png')),
  )
  const items = pngItems(bytes)
  const added = addedNodes(items)
  const next = nextCanvas(saved, snapshot, source, added, bytes)
  return {
    dirty,
    source,
    canvas,
    snapshot,
    saved,
    bytes,
    items,
    added,
    next,
    preview: pngArchive + '/media/preview?version=' + next.version + '&nodeId=tile0',
    refs: '/api/workbench/workspaces/w%3A1/workbenches/ic/projects/p%3A1/assets/asset0/references',
  }
}

function replyPngUpload(route: Route, url: URL, scenario: PngScenario, state: PngRouteState) {
  const req = route.request()
  const path = url.pathname + url.search
  state.calls.push([req.method(), path, req.headers()['content-type']])
  const data = req.postDataBuffer()
  if (!data) throw Error('缺少追加文件')
  state.uploads.push(data)
  if (scenario.dirty) return route.abort()
  return route.fulfill({ json: { status: 'ok', canvas: scenario.next } })
}

function replyPngApi(
  route: Route,
  path: string,
  headers: Record<string, string>,
  scenario: PngScenario,
  state: PngRouteState,
) {
  const req = route.request()
  state.calls.push([req.method(), path, req.postData() ? req.postDataJSON() : (headers.range ?? null)])
  if (path === pngArchive + '/document')
    return route.fulfill({ json: { status: 'ok', canvas: scenario.saved } })
  if (path === pngArchive) return route.fulfill({ json: { status: 'ok', canvas: scenario.next } })
  if (path === scenario.preview)
    return route.fulfill({
      status: 206,
      contentType: 'image/png',
      body: scenario.bytes[0]!.subarray(0, 12),
      headers: { 'Content-Range': 'bytes 0-11/' + scenario.bytes[0]!.length },
    })
  if (path === scenario.refs)
    return route.fulfill({
      json: {
        status: 'ok',
        reference: { state: 'active', projectId: pngTarget.projectId, assetId: 'asset0', versionId: 'v7' },
      },
    })
  return route.abort()
}

export async function installPngScenarioRoute(
  page: Page,
  scripts: Map<string, string>,
  scenario: PngScenario,
) {
  const state: PngRouteState = { calls: [], uploads: [] }
  await page.route('**/*', (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname + url.search
    if (url.origin !== pngSite) {
      state.calls.push('异源')
      return route.abort()
    }
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
    const js = scripts.get(path)
    if (js) return route.fulfill({ contentType: 'text/javascript', body: js })
    if (url.pathname === pngArchive + '/media/png') return replyPngUpload(route, url, scenario, state)
    return replyPngApi(route, path, req.headers(), scenario, state)
  })
  return state
}

export async function appendPngInPage(page: Page, scenario: PngScenario) {
  return page.evaluate(
    async ({ path, canvas, files, dirty, snapshot, source, target }) => {
      const { canvasPng, canvasMedia } = (await import(path)) as typeof import('../lib/business-api/ic.ts')
      const signal = new AbortController().signal
      const versions: number[] = []
      const pieces = files.map((text, i) => ({
        node: { id: 'tile' + i, position: { x: 12 + i, y: -1.2345678 } },
        png: new Blob([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))], { type: 'image/png' }),
      }))
      const fresh = await canvasPng.appendPng(
        {
          workspace: target.workspaceId,
          canvas,
          board: { dirty, snapshot, pendingImports: [] },
          source,
          verify: async () => {},
          signal,
        },
        pieces,
        (base) => versions.push(base.version),
      )
      const copy = fresh.document.nodes[1]!
      const base = canvasMedia.previewBase(target.workspaceId, fresh)
      if (!base) throw Error('缺少归档预览地址')
      await canvasPng.verifyOriginal(
        fresh,
        copy,
        base + encodeURIComponent(copy.id),
        signal,
        target.workspaceId,
      )
      await canvasPng.grant(target.workspaceId, fresh, copy, target.projectId, signal)
      return { versions, fresh, original: canvasPng.asset(source), copy: canvasPng.asset(copy) }
    },
    {
      path: '/ic.js',
      canvas: scenario.canvas,
      files: scenario.bytes.map((data) => data.toString('base64')),
      dirty: scenario.dirty,
      snapshot: scenario.snapshot,
      source: scenario.source,
      target: pngTarget,
    },
  )
}
