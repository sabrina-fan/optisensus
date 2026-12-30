import assert from 'node:assert/strict'
import { existsSync, globSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'
import { chromium, type Page } from '@playwright/test'
import { build } from 'vite'
import { validateCoverage, inspectCoverage, grantErrors } from './business-api-coverage.mts'
import { auditClients } from './business-api-clients.mts'
import { auditEntries } from './business-api-evidence.mts'
import { checkRequests } from './business-api-coverage-requests.mts'
import { probeRequests, compareRequests, matches } from './business-api-probes.mts'

export { validateCoverage }

const root = 'apps/web/lib/business-api'
const output = '.cache/business-api'
const domains = ['ic', 'cy', 'jm', 'shared']
const read = (path: string) => readFileSync(path, 'utf8')
type Catalog = Record<string, string[]>

export function readInventory(domain: string): Catalog {
  const data: unknown = JSON.parse(read(root + '/' + domain + '.json'))
  assert(data && typeof data === 'object' && !Array.isArray(data))
  const rows: Catalog = {}
  for (const [id, names] of Object.entries(data)) {
    assert(/^(?:IC|CY|JM|SH|PL)-\d{3}$/u.test(id), id)
    assert(Array.isArray(names) && names.every((name) => typeof name === 'string'), id)
    rows[id] = names
  }
  return rows
}

export function bundleEntries(available = existsSync) {
  const helpers = ['contract', 'host'].filter((name) => available(root + '/' + name + '.ts'))
  return Object.fromEntries([...domains, ...helpers].map((name) => [name, root + '/' + name + '.ts']))
}

async function compile(write: boolean) {
  const entries = bundleEntries()
  const result = await build({
    configFile: false,
    base: './',
    publicDir: false,
    envDir: false,
    logLevel: 'warn',
    build: {
      write,
      outDir: output,
      lib: { entry: entries, formats: ['es'], fileName: (_, name) => name + '.js' },
    },
  })
  const modules = new Set<string>()
  for (const bundle of Array.isArray(result) ? result : [result]) {
    assert('output' in bundle)
    for (const file of bundle.output) {
      if (file.type !== 'chunk') continue
      for (const path of file.moduleIds) {
        assert(!/node_modules\/(react|next)\/|\/api-base\.ts$|\/[^/]+-proxy\.ts$/u.test(path), path)
        modules.add(relative('.', path))
      }
    }
  }
  return modules
}

export async function auditRequests(write = false) {
  return outsideBundle(await compile(write))
}

function outsideBundle(bundled: Set<string>, errors?: string[]) {
  return globSync('apps/web/{lib,app}/**/*.{ts,tsx,js,jsx,mts,mjs}')
    .sort()
    .flatMap((path) => {
      if (!needsRequestAudit(path, bundled)) return []
      const source = read(path)
      if (!/\b(?:fetch|XMLHttpRequest|EventSource|WebSocket)\b/u.test(source)) return []
      if (path.startsWith('apps/web/app/') && path.endsWith('/route.ts')) {
        assert(!/^\s*['"]use client['"]/mu.test(source), path)
        return []
      }
      try {
        return checkRequests(path, source)
      } catch (error) {
        if (!errors || !(error instanceof assert.AssertionError)) throw error
        errors.push(error.message)
        return []
      }
    })
}

function needsRequestAudit(path: string, bundled: Set<string>) {
  if (!statSync(path).isFile()) return false
  return !bundled.has(path) || path.endsWith('x') || /\/page\.[jt]s$/u.test(path)
}

const factoryKeys = [
  'jm.library.libraryApi',
  'jm.narration.createNarrationApi',
  'jm.narration.openNarrationSession',
  'jm.presets.jmPresetClient',
  'shared.bundles.bundleClient',
  'shared.projectIntent.createProjectIntent',
  'shared.delivery.createDeliveryDownloads',
] as const

const requiredFactoryMembers: Record<string, string[]> = {
  'shared.projectIntent.createProjectIntent': ['submit', 'reset'],
  'shared.delivery.createDeliveryDownloads': ['downloadItem', 'downloadManifest', 'clearGrants'],
}

async function blockBrowserRequests(page: Page, blocked: string[]) {
  await page.routeWebSocket('**/*', async (socket) => {
    blocked.push(socket.url())
    await socket.close()
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === 'http://127.0.0.1') {
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
      if (/^\/[\w.-]+\.m?js$/u.test(url.pathname))
        return route.fulfill({ contentType: 'text/javascript', path: output + url.pathname })
    }
    blocked.push(url.pathname)
    return route.abort()
  })
}

async function domainCatalog(page: Page) {
  const catalog: Catalog = {}
  for (const domain of domains) {
    const entries = await page.evaluate(async (name) => {
      const api: unknown = await import('/' + name + '.js')
      if (!api || typeof api !== 'object') throw new Error(name)
      return Object.entries(api).map(([group, methods]) => {
        const functions = Object.entries(methods)
          .filter(([, member]) => typeof member === 'function')
          .map(([key]) => key)
        return [name + '.' + group, functions.sort()] as const
      })
    }, domain)
    for (const [name, methods] of entries) {
      assert(methods.length, name)
      catalog[name] = methods
    }
  }
  return catalog
}

async function factoryMembers(page: Page, key: string) {
  return page.evaluate(async (key) => {
    const [domain = '', group = '', name = ''] = key.split('.')
    type Factory = (...args: unknown[]) => unknown
    const api = (await import('/' + domain + '.js')) as Record<string, Record<string, Factory>>
    const factory = api[group]?.[name]
    if (typeof factory !== 'function') throw new Error(key)
    const client: unknown =
      name === 'createProjectIntent'
        ? factory()
        : name === 'createDeliveryDownloads'
          ? factory(
              '/api/workbench/workspaces/w/workbenches/cy/projects/p/deliveries',
              new AbortController().signal,
            )
          : factory('workspace', 'jm', 'actor', () => undefined)
    if (!client || typeof client !== 'object') throw new Error(key)
    return Object.entries(client)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => name)
  }, key)
}

async function factoryCatalog(page: Page) {
  // 仅构造已审查的无请求工厂，不调用清单指定的任意函数。
  const factories: Catalog = {}
  for (const key of factoryKeys) {
    factories[key] = await factoryMembers(page, key)
    assert(factories[key].length, key)
    for (const member of requiredFactoryMembers[key] ?? [])
      assert(factories[key].includes(member), key + ' ' + member)
  }
  return factories
}

async function browserCatalog(page: Page) {
  const blocked: string[] = []
  await blockBrowserRequests(page, blocked)
  await page.goto('http://127.0.0.1/')
  const catalog = await domainCatalog(page)
  const factories = await factoryCatalog(page)
  const trace = await probeRequests(page)
  assert.deepEqual(blocked, [])
  return { catalog, factories, trace }
}

function inventory(catalog: Catalog, errors: string[]) {
  const features = new Map<string, string[]>()
  for (const domain of domains) {
    const rows = readInventory(domain)
    for (const [id, names] of Object.entries(rows)) {
      assert(!features.has(id), id)
      const keys = names.map((name) => (name.includes('.') ? name : domain + '.' + name))
      for (const key of keys) if (!Object.hasOwn(catalog, key)) errors.push(id + ' 未导出 ' + key)
      features.set(id, keys)
    }
  }
  const rows = Array.from(
    read('docs/Optisensus.md').matchAll(/^\| ((?:IC|JM|CY|SH|PL)-\d+) \| 【[^】]+】([^|]+)\|/gmu),
    (match) => {
      const [, id = '', name = ''] = match
      const groups = features.get(id)
      assert(groups, id)
      return { id, name: name.trim(), groups }
    },
  )
  assert.equal(rows.length, features.size)
  const used = new Set(rows.flatMap((row) => row.groups))
  for (const key of Object.keys(catalog)) if (!used.has(key)) errors.push('未登记命名空间 ' + key)
  return rows
}

export async function inspectInventory() {
  const errors: string[] = []
  const modules = await compile(true)
  const requests = outsideBundle(modules, errors)
  const files = new Map(
    [...modules].filter((p) => /^apps\/web\/.+\.[cm]?[jt]s$/u.test(p)).map((p) => [p, read(p)]),
  )
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    const { catalog, factories, trace } = await browserCatalog(page)
    const features = inventory(catalog, errors)
    return { features, catalog, factories, requests, trace, files, errors }
  } finally {
    await browser.close()
  }
}

export async function buildInventory() {
  const { errors, ...result } = await inspectInventory()
  assert(!errors.length, errors.join('\n'))
  return result
}

function collectAuditErrors(
  operations: ReturnType<typeof inspectCoverage>['operations'],
  clients: ReturnType<typeof auditClients>,
  matched: { has(row: ReturnType<typeof inspectCoverage>['operations'][number]): boolean },
  trace: Awaited<ReturnType<typeof probeRequests>>,
  entryErrors: string[],
) {
  const confirmed = new Set(
    operations.filter((row) => matched.has(row) || trace.some((t) => matches(row, t))),
  )
  const requestsOnly = operations.filter((row) => !matched.has(row) || trace.some((t) => matches(row, t)))
  return [
    ...clients.errors,
    ...grantErrors(operations, confirmed),
    ...new Set(compareRequests(requestsOnly, trace)),
    ...entryErrors,
  ]
}

function evidenceDetails(
  evidence: ReturnType<typeof auditEntries>['evidence'],
  trace: Awaited<ReturnType<typeof probeRequests>>,
) {
  return evidence.map((item) => {
    // 同一端点可支撑多项操作。匹配仅证明客户端的请求形态，不代表跑过该行登记的用例。
    const observations = trace.flatMap((request, index) =>
      matches(item, request) ? [{ index, via: request.via ?? 'fetch' }] : [],
    )
    return {
      ...item,
      observations,
      verification: item.mediaLine
        ? 'native-media-static'
        : observations.some((o) => o.via === 'fetch')
          ? 'synthetic-fetch'
          : (observations[0]?.via ?? 'static'),
    }
  })
}

export async function auditInventory() {
  const { features, catalog, factories, requests, trace, files, errors } = await inspectInventory()
  const manifests = Object.fromEntries(
    domains.map((domain) => [domain, JSON.parse(read(root + '/coverage/' + domain + '.json')) as unknown]),
  )
  const {
    operations,
    gaps,
    errors: coverageErrors,
  } = inspectCoverage(manifests, features, catalog, factories)
  errors.push(...coverageErrors)
  const clients = auditClients(files, catalog, factories, operations, trace)
  const {
    evidence,
    media,
    matched,
    errors: entryErrors,
  } = auditEntries(
    operations,
    clients.sources,
    clients.dependencies,
    new Set(trace.filter((t) => t.value === 'runs[].playback.url').map((t) => t.client)),
    clients.directGrants,
  )
  errors.push(...collectAuditErrors(operations, clients, matched, trace, entryErrors))
  const pending = operations.filter((row) => row.kind === 'pending')
  const manual = pending.filter((row) => row.features[0]?.startsWith('JM-'))
  const placeholders = pending.filter((row) => row.features[0]?.startsWith('CY-'))
  const details = evidenceDetails(evidence, trace)
  const staticOnly = details
    .filter((item) => item.client && item.verification !== 'synthetic-fetch')
    .map((item) => item.client)
  writeFileSync(
    output + '/evidence.json',
    JSON.stringify(
      {
        errors,
        factories,
        trace,
        media,
        evidence: details,
        manual,
        placeholders,
        staticOnly: [...new Set(staticOnly)],
        review: clients.review,
      },
      null,
      2,
    ) + '\n',
  )
  assert(!errors.length, errors.join('\n'))
  const remaining = [...new Set(requests.map((request) => request.path))]
  return { features, catalog, remaining, requests, operations, gaps }
}

if (import.meta.main) {
  const report = await auditInventory()
  const { features, catalog, operations, gaps } = report
  writeFileSync(output + '/coverage.json', JSON.stringify(report, null, 2) + '\n')
  console.log(
    features.length,
    '项功能登记',
    Object.keys(catalog).length,
    '个命名空间',
    operations.length,
    '项操作',
    gaps.length,
    '项缺口',
  )
}
