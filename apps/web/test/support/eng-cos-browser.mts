import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium, type Page, type Route } from '@playwright/test'
import { build } from 'vite'

const entry = fileURLToPath(new URL('../synthetic-cos.ts', import.meta.url))
const source = `
import {createElement,useLayoutEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {uploadAssetMedia} from '../lib/remake-upload.ts'
import {uploadCyFile} from '../lib/script-pairing-upload.ts'
import {uploadParts} from '../lib/narration-upload.ts'
import {useStudioUploadActions} from '../app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-upload-actions.ts'
const file=new File(['abc'],'clip.mp4',{type:'video/mp4'})
window.part=ticket=>uploadParts(file,ticket)
window.upload=async ticket=>{
 const result=await uploadAssetMedia('ws','p',file,'video')
 if(!result.ok)throw new Error(result.error.message)
 await uploadCyFile('/cy/assets',file,'video')
 await uploadParts(file,ticket)
}
function Studio(){
 let message=''
 const noop=()=>{}
 const actions=useStudioUploadActions({
 base:'/studio',workspaceId:'w',projectId:'p',
 source:{selectedFile:new File(['abcxyz'],'clip.mp4',{type:'video/mp4'}),setSelectedAssetId:noop,setPendingUpload:noop,setReadiness:noop,setSourceBusy:noop,setUploadFlow:noop,uploadCancelRef:{current:false}},
 notice:{setActionError:error=>{message=error?.message??''},setNoticeSafe:noop},
 sourceActions:{refreshAssets:noop,selectSourceVersion:noop}
 })
 useLayoutEffect(()=>{
   window.studio=async resume=>{
     message=''
     if(resume)await actions.handleResumeUpload()
     else await actions.handleStartUpload()
     return {message,stored:JSON.stringify(localStorage)}
   }
   return ()=>{delete window.studio}
 },[actions])
 return null
}
const root=createRoot(document.body.appendChild(document.createElement('div')))
flushSync(()=>root.render(createElement(Studio)))
`

async function bundle(origins?: Origins, mode = 'test') {
  const result = await build({
    configFile: false,
    define: origins
      ? {
          'process.env.NODE_ENV': JSON.stringify(mode),
          'process.env.NEXT_PUBLIC_PLATFORM_LOOPBACK_ORIGIN': JSON.stringify(origins.platform),
          'process.env.NEXT_PUBLIC_COS_LOOPBACK_ORIGIN': JSON.stringify(origins.cos),
        }
      : {},
    envFile: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'cos-client',
        resolveId: (id) => (id === entry ? id : null),
        load: (id) => (id === entry ? source : null),
      },
    ],
    build: { write: false, rolldownOptions: { input: entry } },
  })
  assert.ok(!Array.isArray(result) && 'output' in result)
  const script = result.output.find((item) => item.type === 'chunk')
  assert.ok(script)
  return script.code
}

type BrowserUpload = Window & {
  part: (ticket: unknown) => Promise<void>
  upload: (ticket: unknown) => Promise<void>
  studio: (resume: boolean) => Promise<{ message: string; stored: string }>
}

type Fixture = Record<string, unknown>
type UploadScenario = {
  upload: Fixture
  direct: Fixture
  receipt: Fixture
  events: string[]
  writes: string[]
  resume: boolean
  downgrade: boolean
  mismatch: boolean
}
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'PUT,POST',
  'access-control-allow-headers': '*',
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, headers, json: body })
}

function platformRequest(route: Route, url: URL, { events, direct, receipt }: UploadScenario) {
  const part = Number(url.searchParams.get('partNumber'))
  const action = url.searchParams.get('action')
  events.push(action + String(part))
  if (action === 'prepare') return json(route, { direct })
  if (action === 'confirm')
    return json(route, {
      ...receipt,
      partNumber: part,
      ...(part === 2 ? { sha256: '3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282' } : {}),
    })

  return route.abort()
}

async function bucketRequest(route: Route, { events, writes, resume }: UploadScenario) {
  const req = route.request()
  events.push('put')
  const h = await req.allHeaders()
  writes.push(
    [
      req.postDataBuffer()?.toString(),
      req.postDataBuffer()?.length,
      h.cookie,
      h.authorization,
      h.referer,
    ].join('|'),
  )
  if (!resume && events.includes('prepare2')) return json(route, { message: 'private' }, 403)
  return route.fulfill({ status: resume ? 412 : 200, headers })
}

function webRequest(
  route: Route,
  path: string,
  { events, upload, receipt, resume, downgrade, mismatch }: UploadScenario,
) {
  if (path.endsWith('/source-readiness')) return json(route, {})
  if (path.endsWith('/complete')) {
    events.push('complete')
    return json(route, {
      status: 'ok',
      asset: {
        id: 'asset',
        name: 'clip',
        category: 'video',
        purpose: 'source',
        status: 'ready',
        versionCount: 1,
      },
      version: {
        ...receipt,
        versionId: 'v1',
        fileName: 'clip.mp4',
        versionNumber: 1,
        contentType: 'video/mp4',
      },
    })
  }
  if (path.startsWith('/studio/')) {
    if (path.includes('/parts/')) return json(route, { message: 'unexpected proxy' }, 400)
    events.push(path.split('/').at(-1) ?? '')
    return json(route, {
      status: 'ok',
      upload: {
        ...upload,
        byteSize: 6,
        partCount: 2,
        uploadedParts: resume ? [mismatch ? { ...receipt, sha256: 'wrong' } : receipt] : [],
        ...(downgrade ? { uploadGrant: undefined } : {}),
      },
    })
  }
  if (path.endsWith('/uploads')) return json(route, { status: 'ok', upload })
  return route.abort()
}

function handleRequest(route: Route, scenario: UploadScenario) {
  const req = route.request()
  const url = new URL(req.url())
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
  if (url.href === 'https://web.test/')
    return route.fulfill({ contentType: 'text/html', body: '<main></main>' })

  if (url.origin === 'https://platform.test') return platformRequest(route, url, scenario)
  if (req.method() === 'PUT' && req.url() === scenario.direct.url) return bucketRequest(route, scenario)
  if (url.origin === 'https://web.test') return webRequest(route, url.pathname, scenario)
  return route.abort()
}

export async function browserFlow(upload: Fixture, direct: Fixture, receipt: Fixture) {
  const script = await bundle()
  const browser = await chromium.launch({ timeout: 10000 })
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    const events: string[] = []
    const writes: string[] = []

    const scenario = {
      upload,
      direct,
      receipt,
      events,
      writes,
      resume: false,
      downgrade: false,
      mismatch: false,
    }
    await page.route('**/*', (route) => handleRequest(route, scenario))
    await page.goto('https://web.test/')
    await page.addScriptTag({ content: script })
    await page.evaluate((data) => (window as unknown as BrowserUpload).upload(data), upload)
    assert.deepEqual(events.splice(0), [
      'prepare1',
      'put',
      'confirm1',
      'complete',
      'prepare1',
      'put',
      'confirm1',
      'complete',
      'prepare1',
      'put',
      'confirm1',
    ])
    assert.deepEqual(writes, Array<string>(3).fill('abc|3|||'))
    const studio = (again: boolean) =>
      page.evaluate((value) => (window as unknown as BrowserUpload).studio(value), again)
    const first = await studio(false)
    assert.match(first.message, /权限/u)
    assert.doesNotMatch(first.stored, /sig=|synthetic|https:/u)
    assert.deepEqual(events.splice(0), ['uploads', 'prepare1', 'put', 'confirm1', 'prepare2', 'put'])
    scenario.resume = true
    scenario.downgrade = true
    assert.ok((await studio(true)).message)
    assert.deepEqual(events.splice(0), ['grant'])
    scenario.downgrade = false
    scenario.mismatch = true
    assert.ok((await studio(true)).message)
    assert.deepEqual(events.splice(0), ['grant'])
    scenario.mismatch = false
    assert.equal((await studio(true)).stored, '{}')
    assert.deepEqual(events, ['grant', 'prepare2', 'put', 'confirm2', 'complete'])
    assert.deepEqual(writes.slice(3), ['abc|3|||', 'xyz|3|||', 'xyz|3|||'])
  } finally {
    await browser.close()
  }
}

async function listen(server: ReturnType<typeof createServer>) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return 'http://127.0.0.1:' + address.port
}

type Origins = { platform: string; cos: string }
type Loopback = { destination: string; messages: string[]; remotePrepares: number }

function loopbackServers(state: Loopback, direct: Fixture, receipt: Fixture) {
  const { messages } = state
  const bucket = createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'business=synthetic' })
      res.end('<main></main>')
      return
    }
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      messages.push(
        [
          req.method,
          req.headers['content-length'],
          Buffer.concat(chunks).toString(),
          req.headers.cookie,
          req.headers.referer,
          req.headers['x-cos-forbid-overwrite'],
        ].join('|'),
      )
      res.end()
    })
  })
  const platform = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    const action = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('action')
    messages.push(String(action))
    const target = new URL(String(direct.url))
    return res.end(
      JSON.stringify(
        action === 'prepare'
          ? { direct: { ...direct, url: state.destination + target.pathname + target.search } }
          : receipt,
      ),
    )
  })

  return { bucket, platform }
}

function mockExternal(page: Page, origins: Origins, state: Loopback, direct: Fixture, unexpected: string[]) {
  return page.route('**/*', (route) => {
    const origin = new URL(route.request().url()).origin
    if (origin === origins.platform || origin === origins.cos) return route.continue()
    if (origin === 'https://platform.test') {
      const target = new URL(String(direct.url))
      state.remotePrepares++
      return route.fulfill({
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
        json: { direct: { ...direct, url: origins.cos + target.pathname + target.search } },
      })
    }
    unexpected.push('blocked')
    return route.abort()
  })
}

function sendPart(page: Page, upload: Fixture, direct: Fixture, origin: string) {
  return page.evaluate(
    async (data) => {
      try {
        await (window as unknown as BrowserUpload).part(data)
        return 'ok'
      } catch (error) {
        return error instanceof Error ? error.message : 'unknown'
      }
    },
    {
      ...upload,
      uploadGrant: {
        method: 'PUT',
        expiresAt: direct.expiresAt,
        url: origin + '/v1/cos/grants/g?sig=synthetic&transport=cos-direct-v1',
      },
    },
  )
}

async function checkOrigins(page: Page, origins: Origins, state: Loopback, upload: Fixture, direct: Fixture) {
  const { messages } = state
  const unexpected: string[] = []
  await mockExternal(page, origins, state, direct, unexpected)
  await page.goto(origins.cos)
  const send = (origin: string) => sendPart(page, upload, direct, origin)
  await page.addScriptTag({ content: await bundle(origins) })
  state.destination = origins.cos
  assert.equal(await send(origins.platform), 'ok')
  assert.deepEqual(messages.splice(0), ['prepare', 'PUT|3|abc|||true', 'confirm'])
  const unknown = 'http://127.0.0.1:1'
  for (const origin of [origins.cos, unknown, 'https://localhost', 'https://127.0.0.1', 'https://[::1]']) {
    assert.match(await send(origin), /授权无效/u)
    assert.deepEqual(messages, [])
  }
  for (state.destination of [origins.platform, unknown]) {
    assert.match(await send(origins.platform), /授权无效/u)
    assert.deepEqual(messages.splice(0), ['prepare'])
  }
  state.destination = origins.cos
  await page.addScriptTag({ content: await bundle(origins, 'production') })
  assert.match(await send(origins.platform), /授权无效/u)
  assert.deepEqual(messages, [])
  assert.match(await send('https://platform.test'), /授权无效/u)
  assert.equal(state.remotePrepares, 1)
  assert.deepEqual(messages, [])
  assert.deepEqual(unexpected, [])
}

export async function loopbackFlow(upload: Fixture, direct: Fixture, receipt: Fixture) {
  const state: Loopback = { destination: '', messages: [], remotePrepares: 0 }
  const { bucket, platform } = loopbackServers(state, direct, receipt)
  try {
    const origins = { platform: await listen(platform), cos: await listen(bucket) }
    const browser = await chromium.launch({ timeout: 10000 })
    try {
      const page = await browser.newPage({ serviceWorkers: 'block' })

      await checkOrigins(page, origins, state, upload, direct)
    } finally {
      await browser.close()
    }
  } finally {
    for (const server of [platform, bucket]) {
      server.closeAllConnections()
      server.close()
    }
  }
}
