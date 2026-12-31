import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { build } from 'vite'
import { text } from 'node:stream/consumers'
import { asRecord, readJsonRecord } from '../../apps/web/lib/identity-client.ts'
import { loadProjectForSession } from '../../apps/web/lib/project-page-access.ts'
import { startNarrationWebServices } from '../../apps/web/test/support/jm-001-narration-web-services.mts'
import { configureSegmentReviewBudgets } from '../../apps/web/test/support/jm-001-narration-web-fixtures.mts'
import { videoBill } from '../../apps/web/test/support/jm-cny-gateway.mts'
import { syntheticClip } from '../../apps/api/test/support/jm-014-composition-media.mts'
import { prepareManualComposedTask } from '../../apps/web/test/support/jm-011-remake-web-flow.mts'
import {
  createGenerationTaskViaApi,
  seedGeneratedArtifact,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  seedTailFrameFixture,
  WEB_GEN_PROFILE,
  type GenerationEnvelope,
} from '../../apps/web/test/support/jm-010-generation-web-flow.mts'

const bundle = await build({
  configFile: false,
  logLevel: 'error',
  build: {
    write: false,
    lib: { entry: join(import.meta.dirname, 'studio-api.ts'), formats: ['es'] },
  },
})
const output = Array.isArray(bundle) ? bundle[0] : bundle
if (!output || !('output' in output) || output.output.length !== 1 || output.output[0]?.type !== 'chunk')
  throw new Error('口播接口模块构建失败')
const client = output.output[0].code
const services = await startNarrationWebServices({
  batch: 'jmpreview',
  label: '数字人口播预览',
  media: true,
  bill: videoBill(),
  partSizeBytes: 1_048_576,
  screenshotDir: import.meta.dirname,
})
const site = new URL(services.webBase)
const studio = `/workbench/jm/projects/${services.projectId}/narration`
const resources = new Map([
  ['/studio.html', 'text/html'],
  ['/art.js', 'text/javascript'],
  ['/connected.css', 'text/css'],
  ['/connected.js', 'text/javascript'],
])
const server = createServer((req, res) => {
  void serve(req, res)
})

function validOrigin(req: IncomingMessage, port: number) {
  const host = '127.0.0.1:' + port
  const origin = 'http://' + host
  if (req.headers.host !== host) return false
  if (req.headers.origin && req.headers.origin !== origin) return false
  if (req.headers['sec-fetch-site'] === 'cross-site' && req.headers['sec-fetch-mode'] !== 'navigate')
    return false
  return req.method === 'GET' || req.method === 'HEAD' || req.headers.origin === origin
}
function proxyRequest(req: IncomingMessage, res: ServerResponse, path: string) {
  if (!path.startsWith('/') || path.startsWith('//')) return res.writeHead(400).end()
  const headers = {
    ...req.headers,
    host: site.host,
    cookie: services.ownerCookie,
    'accept-encoding': 'identity',
  }
  if (headers.origin) headers.origin = site.origin
  if (headers.referer) headers.referer = site.origin + '/'
  const upstream = request(site, { path, method: req.method, headers }, (response) => {
    void forward(response, res, path)
  })
  upstream.on('error', () => res.writeHead(502).end())
  req.pipe(upstream)
}
async function generatedMedia(response: IncomingMessage) {
  const body = await text(response)
  const { attempt } = JSON.parse(body) as GenerationEnvelope
  if (attempt?.artifact) {
    seedGeneratedArtifact(services, attempt)
    seedTailFrameFixture(services, attempt.artifact.platformVersionId)
  }

  return body
}
async function serve(req: IncomingMessage, res: ServerResponse) {
  const address = server.address()
  if (!address || typeof address === 'string') return res.writeHead(503).end()
  if (!validOrigin(req, address.port)) return res.writeHead(403).end()
  try {
    const path = req.url ?? '/'
    await route(req, res, path)
  } catch {
    res.writeHead(404).end()
  }
}

async function studioContext() {
  const { ownerCookie: cookie, apiBase: baseUrl, workspaceId, projectId } = services
  const session = await fetch(new URL('/api/workbench', site), {
    headers: { cookie, Accept: 'application/json' },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  const body = await readJsonRecord(session)
  const id = asRecord(body?.user)?.id
  if (!session.ok || body?.status !== 'ok' || id !== services.ownerUserId) return
  const result = await loadProjectForSession(
    { cookie, baseUrl },
    { workbench: 'jm', projectId },
    workspaceId,
    'jm',
  )
  if (result.kind !== 'ready' || !result.context.project.canWrite) return
  return {
    workspaceId,
    projectId,
    detail: result.context.detail,
    assets: services.assetsBase,
    actor: createHash('sha256').update(id).digest('hex'),
  }
}

async function route(req: IncomingMessage, res: ServerResponse, path: string) {
  if (path === '/studio-api.js') {
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }).end(client)
    return
  }
  if (path === '/studio-context') {
    const context = await studioContext().catch(() => undefined)
    res
      .writeHead(context ? 200 : 403, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      .end(JSON.stringify(context ?? { status: 'denied' }))
    return
  }
  if (path === '/') return res.writeHead(302, { location: '/studio.html' }).end()
  if (path === '/connected.html') {
    res
      .writeHead(302, {
        location: studio + '?workspaceId=' + encodeURIComponent(services.workspaceId),
        'cache-control': 'no-store',
      })
      .end()
    return
  }
  const type = resources.get(path)
  if (type) {
    const file = await readFile(
      new URL(
        path === '/art.js' ? '../../docs/prototypes/redesign/scripts/art.js' : '.' + path,
        import.meta.url,
      ),
    )
    const data =
      path === '/studio.html'
        ? file
            .toString()
            .replace('default-src', `connect-src 'self' ${new URL(services.assetsBase).origin}; default-src`)
        : file
    res.writeHead(200, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store' }).end(data)
    return
  }

  proxyRequest(req, res, path)
}

async function forward(response: IncomingMessage, res: ServerResponse, path: string) {
  try {
    const status = response.statusCode ?? 502
    const result = response.headers
    delete result['set-cookie']
    if (result.location?.startsWith(site.origin + '/')) {
      result.location = result.location.slice(site.origin.length)
    }
    if (response.statusCode === 200 && /\/generation\/(submit|replace|remake|collect)$/.test(path)) {
      const body = await generatedMedia(response)
      res.writeHead(200, result).end(body)
      return
    }
    if (path.split('?')[0] === studio && result['content-type']?.includes('text/html')) {
      const html = await text(response)
      const extras =
        '<link rel="stylesheet" href="/connected.css"><script defer src="/art.js"></script><script defer src="/connected.js"></script>'
      delete result['content-length']
      delete result.etag
      result['cache-control'] = 'no-store'
      res.writeHead(status, result).end(html.replace('</head>', extras + '</head>'))
      return
    }
    res.writeHead(status, result)
    response.pipe(res)
  } catch {
    res.destroy()
  }
}

try {
  await configureSegmentReviewBudgets(services)
  seedGenerationWebProfiles(services)
  await seedGenerationWebUsage(services)
  await prepareManualComposedTask(services, {
    name: '双色试片 · 已合成',
    red4: syntheticClip({ color: 'red', seconds: 4 }),
    blue4: syntheticClip({ color: 'blue', seconds: 4 }),
  })
  for (const [name, lines] of [
    ['黄昏漫游', ['沿着街角的石阶，一直走到港口。']],
    ['沙丘之上', ['日落前的最后五分钟，风把沙丘一层层推向远方。', '沿着这条金色的山脊，和我一起走进暮色。']],
  ] as const) {
    await createGenerationTaskViaApi(services, {
      name,
      segments: lines.map((text) => ({ text, duration: 5 })),
      profileKey: WEB_GEN_PROFILE,
      budgetCny: '1.000000',
    })
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('预览启动失败')
  console.log(`http://127.0.0.1:${address.port}/studio.html`)
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(resolve, 2 * 60 * 60 * 1000)
    const stop = () => {
      clearTimeout(timeout)
      resolve()
    }
    process.once('SIGTERM', stop)
    process.once('SIGINT', stop)
  })
} finally {
  server.close()
  server.closeAllConnections()
  await services.close()
}
