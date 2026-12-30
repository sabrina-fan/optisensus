import { fileURLToPath } from 'node:url'
import type { Page, Route } from '@playwright/test'
import { build } from 'vite'
import { sessionAccountKey } from '../lib/workbench-session-identity.ts'
import {
  historyAccount,
  historyActor,
  historyProject,
  historyRow,
} from './business-ic-history-voice-fixtures.mts'

const site = 'https://ic.invalid'

export async function buildIcScripts() {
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

type StaticData = {
  visibility: string
  grant: string
  lookup: string
  file: { assetId: string; versionId: string; fileName: string; contentType: string; byteSize: number }
}

function staticReply(route: Route, path: string, data: StaticData) {
  const reply = (payload: object, status = 200) =>
    route.fulfill({ status, json: { status: 'ok', ...payload } })
  if (path === historyAccount) return reply(historyActor)
  if (path === data.visibility) return reply({ excludedIds: [] })
  if (path === data.grant)
    return reply(
      {
        grant: {
          url: '/bytes?version=new',
          versionId: 'new',
          method: 'GET',
          purpose: 'transfer',
          expiresAt: '2099-01-01T00:00:00Z',
        },
      },
      201,
    )
  if (path === '/bytes?version=new')
    return route.fulfill({ body: 'v002', contentType: data.file.contentType })
  if (path === data.lookup) return reply({ voice: { revision: 5, state: 'ready' } })
  return route.abort()
}

export async function installStaticIcRoute(page: Page, scripts: Map<string, string>) {
  const visibility = historyProject + '/generation-history/visibility'
  const grant = historyProject + '/assets/output/versions/new/read-grants'
  const lookup = historyProject + '/speech/voice-clones/lookup'
  const source = { assetId: 'sample', versionId: 'original', enrollmentProfileKey: 'enroll' }
  const file = {
    assetId: 'output',
    versionId: 'new',
    fileName: '新版.mp4',
    contentType: 'video/mp4',
    byteSize: 4,
  }
  const row = historyRow(file)
  const calls: unknown[] = []
  const data = { visibility, grant, lookup, file } satisfies StaticData
  await page.route('**/*', (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname + url.search
    if (url.origin !== site) return route.abort()
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
    const js = scripts.get(path)
    if (js) return route.fulfill({ contentType: 'text/javascript', body: js })
    calls.push([req.method(), path, req.postData() ? req.postDataJSON() : null])
    return staticReply(route, path, data)
  })
  return {
    site,
    visibility,
    grant,
    source,
    file,
    row,
    calls,
    accountKey: sessionAccountKey('alice'),
  }
}
