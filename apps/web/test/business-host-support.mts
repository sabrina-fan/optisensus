import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import type { Page } from '@playwright/test'

declare global {
  interface Window {
    __bindBusinessHost: typeof import('../lib/business-api/host.ts').bindBusinessHost
  }
}

const source = (file: string) => fileURLToPath(new URL('../lib/business-api/' + file, import.meta.url))
const actor = createHash('sha256').update('synthetic').digest('hex')
export const exampleHtml = () => readFileSync(source('example.html'), 'utf8')

export function context(workbench: 'ic' | 'cy' | 'jm', canWrite = false) {
  return {
    actor,
    projectId: 'p',
    detail: {
      workspace: { id: 'w', name: '样例空间' },
      workbench,
      label: '样例',
      entitlementId: 'grant',
      role: canWrite ? ('member' as const) : ('viewer' as const),
      canWrite,
      canManageMembers: false,
      canConfigure: false,
      projects: [{ id: 'p', name: '春日手记', version: 1, updatedAt: '2026-01-01', canWrite }],
    },
  }
}

export async function bundle(entries: string[]) {
  const entry = Object.fromEntries(entries.map((name) => [name, source(name + '.ts')]))
  const output = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, formats: ['es'], fileName: (_, name) => name + '.js' } },
  })
  const scripts = new Map<string, string>()
  for (const result of Array.isArray(output) ? output : [output]) {
    if ('output' in result) {
      for (const item of result.output) {
        if (item.type === 'chunk') scripts.set('/' + item.fileName, item.code)
      }
    }
  }
  return scripts
}

type ServeState = {
  id: string
  canWrite: boolean
  blocked: string[]
  calls: string[]
  revoked: boolean
}

type Reply = { json: unknown } | { status: number }

const editorPath = '/api/workbench/workspaces/w/workbenches/cy/projects/p/editor'
const jmTasksPath = '/api/workbench/workspaces/w/workbenches/jm/projects/p/jm/tasks'

function projectReply(pathname: string, state: ServeState) {
  for (const kind of ['ic', 'cy', 'jm'] as const) {
    if (pathname !== '/api/workbench/workspaces/w/workbenches/' + kind + '/projects') continue
    const { detail } = context(kind, state.canWrite)
    if (state.revoked) detail.projects = []
    return { json: { status: 'ok', ...detail } }
  }
  return undefined
}

function mockReply(pathname: string, state: ServeState): Reply | undefined {
  if (pathname === '/simulate-revocation') {
    state.revoked = true
    return { status: 204 }
  }
  if (pathname === '/api/workbench') {
    return { json: { status: 'ok', user: { id: state.id, name: '样例用户' } } }
  }
  if (pathname === editorPath) {
    return {
      json: { status: 'ok', editor: { initialized: false, currentRevision: null, revisions: [] } },
    }
  }
  if (pathname === jmTasksPath) return { json: { status: 'ok', tasks: [] } }
  return projectReply(pathname, state)
}

export async function serve(page: Page, scripts: Map<string, string>, html = '<!doctype html>') {
  const state: ServeState = {
    id: 'synthetic',
    canWrite: false,
    blocked: [],
    calls: [],
    revoked: false,
  }
  await page.route('**/*', (route) => {
    const request = route.request()
    const { origin, pathname } = new URL(request.url())
    if (origin === 'http://127.0.0.1' && request.method() === 'GET') {
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: html })
      const script = scripts.get(pathname)
      if (script) return route.fulfill({ contentType: 'text/javascript', body: script })
      state.calls.push(pathname)
      const reply = mockReply(pathname, state)
      if (reply) return route.fulfill(reply)
    }
    state.blocked.push(request.method() + ' ' + request.url())
    return route.abort()
  })
  await page.goto('http://127.0.0.1/')
  return state
}

export async function serveHost(page: Page, entries: string[] = ['host']) {
  const state = await serve(page, await bundle(entries))
  await page.evaluate(async () => {
    const url = '/host.js'
    const { bindBusinessHost } = (await import(url)) as typeof import('../lib/business-api/host.ts')
    window.__bindBusinessHost = bindBusinessHost
  })
  return state
}
