import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { domains } from './api-docs-types.mts'
import { chromium, type Page } from '@playwright/test'
import { probeRequests } from './business-api-probes.mts'
import { build } from 'vite'
import { bundleEntries } from './business-api.mts'

const root = '/api/workbench/workspaces/w%201/workbenches/'
const cases = [
  ['shared.workspace.readSession', '/api/workbench', { status: 'ok', user: { id: 'actor' } }],
  ['ic.image.fetchImageProjects', root + 'ic/projects', { status: 'ok', projects: [] }],
  [
    'cy.editor.fetchEditorState',
    root + 'cy/projects/p%202/editor',
    { status: 'ok', editor: { initialized: false, currentRevision: null, revisions: [], active: null } },
  ],
  ['jm.narration.createNarrationApi.list', root + 'jm/projects/p%202/jm/tasks', { status: 'ok', tasks: [] }],
] as const

async function checkExamples(page: Page) {
  const result = await page.evaluate(async () => {
    type Outcome = { ok: boolean; value: { json(): Promise<unknown> }; error?: { kind: string } }
    type ExampleApi = {
      readSession(signal: AbortSignal): Promise<Outcome>
      listImageProjects(workspaceId: string): Promise<unknown>
      readEditor(workspaceId: string, projectId: string): Promise<unknown>
      listTasks(workspaceId: string, projectId: string): Promise<unknown>
    }
    type Contract = {
      runBusinessCall: (call: () => Response | Promise<Response>) => Promise<Outcome>
    }
    const entry = '/read.mjs'
    const client = (await import(entry)) as ExampleApi
    const session = await client.readSession(new AbortController().signal)
    const images = await client.listImageProjects('w 1')
    const editor = await client.readEditor('w 1', 'p 2')
    const tasks = await client.listTasks('w 1', 'p 2')
    const contract = '/contract.js'
    const { runBusinessCall } = (await import(contract)) as Contract
    const kinds: string[] = []
    for (const code of ['JM_TASK_CONFLICT', 'PRICE_CHANGED']) {
      const outcome = await runBusinessCall(() => Response.json({ code, message: code }, { status: 409 }))
      kinds.push(outcome.error?.kind ?? 'missing')
    }
    const invalid = await runBusinessCall(() => {
      throw Object.assign(new Error('invalid'), { code: 'JM_TASK_VERSION_INVALID', status: 0 })
    })
    kinds.push(invalid.error?.kind ?? 'missing')
    return { session: session.ok && (await session.value.json()), images, editor, tasks, kinds }
  })
  assert.deepEqual(result.session, cases[0][2])
  assert.deepEqual(result.images, { ok: true, value: { ok: true, projects: [] } })
  assert.deepEqual(result.editor, { ok: true, value: cases[2][2].editor })
  assert.deepEqual(result.tasks, { ok: true, value: [] })
  assert.deepEqual(result.kinds, ['version-conflict', 'price-conflict', 'rejected'])
}

async function observe(dir: string) {
  const browser = await chromium.launch({ timeout: 15000 })
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    const blocked: string[] = []
    const calls: string[] = []
    await page.routeWebSocket('**/*', async (socket) => {
      blocked.push('socket')
      await socket.close()
    })
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin === 'http://127.0.0.1') {
        const row = cases[calls.length]
        if (row && url.pathname === row[1]) {
          calls.push(route.request().method() + ' ' + url.pathname + url.search)
          return route.fulfill({ json: row[2] })
        }
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
        if (/^\/[\w.-]+\.m?js$/u.test(url.pathname))
          return route.fulfill({ contentType: 'text/javascript', path: dir + url.pathname })
      }
      blocked.push(url.pathname)
      return route.abort()
    })
    await page.goto('http://127.0.0.1/')
    await checkExamples(page)
    assert.deepEqual(
      calls,
      cases.map(([, path]) => 'GET ' + path),
    )
    const runtime = await page.evaluate(async (names) => {
      const catalog: Record<string, string[]> = {}
      for (const domain of names) {
        const api = (await import('/' + domain + '.js')) as unknown as Record<string, Record<string, unknown>>
        for (const [group, values] of Object.entries(api)) {
          catalog[domain + '.' + group] = Object.keys(values)
            .filter((k) => typeof values[k] === 'function')
            .sort()
        }
      }
      return catalog
    }, domains)
    const trace = await probeRequests(page)
    assert.deepEqual(blocked, [])
    console.log(calls.join('\n'), '\n冲突分流 3/3，探针记录', trace.length)
    return { runtime, trace, probes: cases.map(([client, path]) => ({ client, path, method: 'GET' })) }
  } finally {
    await browser.close()
  }
}

function chunkModules(item: { type: string; moduleIds?: readonly string[] }) {
  return item.type === 'chunk' && item.moduleIds ? item.moduleIds : []
}

function addModuleSource(files: Map<string, string>, id: string) {
  const path = relative('.', id)
  if (/^apps\/web\/.+\.[cm]?[jt]s$/u.test(path)) files.set(path, readFileSync(path, 'utf8'))
}

function bundleSources(built: Awaited<ReturnType<typeof build>>) {
  const files = new Map<string, string>()
  for (const bundle of Array.isArray(built) ? built : [built]) {
    assert('output' in bundle)
    for (const item of bundle.output) for (const id of chunkModules(item)) addModuleSource(files, id)
  }
  return files
}

export async function examples() {
  const cache = '.cache/back-apidocs'
  mkdirSync(cache, { recursive: true })
  const snippet = readFileSync('docs/shared-api/README.md', 'utf8').match(
    /\x60{3}js\n([\s\S]*?)\n\x60{3}/u,
  )?.[1]
  const dir = mkdtempSync(resolve(cache, 'examples-'))
  try {
    assert(snippet, '缺少手册示例')
    const built = await build({
      base: './',
      configFile: false,
      publicDir: false,
      envDir: false,
      logLevel: 'error',
      build: {
        emptyOutDir: false,
        outDir: dir,
        lib: { entry: bundleEntries(), formats: ['es'], fileName: (_, name) => name + '.js' },
      },
    })
    writeFileSync(dir + '/read.mjs', snippet)
    return { ...(await observe(dir)), files: bundleSources(built) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
if (import.meta.main) await examples()
