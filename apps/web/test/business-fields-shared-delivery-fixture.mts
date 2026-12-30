import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'
import { build } from 'vite'

const base = '/api/workbench/workspaces/ws/workbenches/cy/projects/p/deliveries'
const issue = base + '/archive/items/item/download-grants'
const manifestPath = base + '/archive/manifest'

function closeServer(server: Server) {
  return new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
}

async function startDeliveryServer() {
  const requests: string[] = []
  const server = createServer((request, response) => {
    const path = request.url ?? ''
    requests.push(request.method + ' ' + path)
    if (!/^\/files\/v[12]\/\d+$/u.test(path)) return response.writeHead(404).end()
    response.writeHead(200, { 'Content-Type': 'application/octet-stream' })
    return response.end('素材' + path)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('本地下载服务启动失败')
  return {
    origin: 'http://127.0.0.1:' + address.port,
    requests,
    close: () => closeServer(server),
  }
}

async function installDeliveryRoutes(page: Page, origin: string, requests: string[]) {
  const versions = ['v1', 'v1', 'v2']
  let issued = 0
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = request.url()
    if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<main></main>' })
    if (!url.startsWith(origin + '/')) return route.abort()
    const path = url.slice(origin.length)
    if (path.startsWith('/files/')) return route.continue()
    requests.push(request.method() + ' ' + path)
    if (path === issue) {
      const versionId = versions[issued++]
      const grant = {
        grantId: 'grant-' + issued,
        archiveId: 'archive',
        itemId: 'item',
        versionId,
        url: '/files/' + versionId + '/' + issued,
        method: 'GET',
        purpose: 'transfer',
        expiresAt: new Date(Date.now() + 60000).toISOString(),
        renewedFromGrantId: null,
      }
      return route.fulfill({ json: { status: 'ok', grant } })
    }
    if (path === manifestPath)
      return route.fulfill({
        json: { status: 'ok', manifestSha256: 'digest', manifest: { items: [{ versionId: 'v2' }] } },
      })
    return route.abort()
  })
}

async function mountDeliveryClient(page: Page) {
  const entry = fileURLToPath(new URL('../lib/delivery-client.ts', import.meta.url))
  const bundle = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, name: 'delivery', formats: ['iife'] } },
  })
  const result = Array.isArray(bundle) ? bundle[0] : bundle
  if (!result || !('output' in result)) throw Error('交付客户端离线构建失败')
  for (const item of result.output) {
    if (item.type === 'chunk') await page.addScriptTag({ content: item.code })
  }
  await page.addScriptTag({
    content: `
      const downloads = delivery.createDeliveryDownloads('${base}', new AbortController().signal)
      function download(versionId) {
        return downloads.downloadItem('archive', { id: 'item', versionId, fileName: '作品.txt' })
      }
    `,
  })
  return (expression: string, fileName: string) => downloadFromPage(page, expression, fileName)
}

async function downloadFromPage(page: Page, expression: string, fileName: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 5000 }),
    page.evaluate(expression),
  ])
  expect(file.suggestedFilename()).toBe(fileName)
  return readFile(await file.path(), 'utf8')
}

export async function startDeliveryFixture(page: Page) {
  const server = await startDeliveryServer()
  await installDeliveryRoutes(page, server.origin, server.requests)
  await page.goto(server.origin)
  return { base, requests: server.requests, close: server.close }
}

export { mountDeliveryClient }
