import assert from 'node:assert/strict'
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'
import { chromium, type Page } from '@playwright/test'
import { build } from 'vite'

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

async function compile() {
  const entries = Object.fromEntries(domains.map((domain) => [domain, root + '/' + domain + '.ts']))
  const result = await build({
    configFile: false,
    base: './',
    publicDir: false,
    envDir: false,
    logLevel: 'warn',
    build: {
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

function remainingRequests(modules: Set<string>) {
  return globSync('apps/web/{lib,app}/**/*.{ts,tsx}')
    .filter((path) => {
      if (modules.has(path) || path.endsWith('/route.ts') || path.endsWith('-proxy.ts')) return false
      return /\b(?:fetch|XMLHttpRequest|EventSource|WebSocket)\s*\(/u.test(read(path))
    })
    .sort()
}

async function browserCatalog(page: Page) {
  const blocked: string[] = []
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
  await page.goto('http://127.0.0.1/')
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
  assert.deepEqual(blocked, [])
  return catalog
}

function inventory(catalog: Catalog) {
  const features = new Map<string, string[]>()
  for (const domain of domains) {
    const rows = readInventory(domain)
    for (const [id, names] of Object.entries(rows)) {
      assert(!features.has(id), id)
      const keys = names.map((name) => (name.includes('.') ? name : domain + '.' + name))
      for (const key of keys) assert(Object.hasOwn(catalog, key), id + ' ' + key)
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
  assert.deepEqual(
    Object.keys(catalog).filter((key) => !used.has(key)),
    [],
  )
  return rows
}

async function main() {
  const modules = await compile()
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    const catalog = await browserCatalog(page)
    const features = inventory(catalog)
    const remaining = remainingRequests(modules)
    const report = { features, catalog, remaining }
    writeFileSync(output + '/coverage.json', JSON.stringify(report, null, 2) + '\n')
    console.log(features.length, '项功能登记', Object.keys(catalog).length, '个命名空间', remaining)
  } finally {
    await browser.close()
  }
}

if (import.meta.main) await main()
