import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import type { Page, Route } from '@playwright/test'

export async function nodeHost(
  page: Page,
  entry: string,
  html: string,
  api?: (route: Route) => Promise<void>,
) {
  const bundle = await build({
    configFile: false,
    publicDir: false,
    envDir: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL(entry, import.meta.url)),
        formats: ['es'],
        fileName: () => 'entry.js',
      },
    },
  })
  const files = new Map<string, string>()
  for (const output of Array.isArray(bundle) ? bundle : [bundle]) {
    if (!('output' in output)) continue
    for (const file of output.output) if (file.type === 'chunk') files.set('/' + file.fileName, file.code)
  }
  const unexpected: string[] = []
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin === 'https://node.invalid') {
      if (url.pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><meta charset="utf-8">' + html,
        })
      const body = files.get(url.pathname)
      if (body) return route.fulfill({ contentType: 'text/javascript', body })
      if (api && url.pathname.startsWith('/api/')) return api(route)
    }
    unexpected.push(url.href)
    return route.abort()
  })
  await page.goto('https://node.invalid')
  return unexpected
}
