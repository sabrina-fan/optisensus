import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { build } from 'vite'

const entry = fileURLToPath(new URL('../synthetic-cos.ts', import.meta.url))
const source = `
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
window.studio=async resume=>{
 let message=''
 const noop=()=>{}
 const actions=useStudioUploadActions({
 base:'/studio',workspaceId:'w',projectId:'p',
 source:{selectedFile:new File(['abcxyz'],'clip.mp4',{type:'video/mp4'}),setSelectedAssetId:noop,setPendingUpload:noop,setReadiness:noop,setSourceBusy:noop,setUploadFlow:noop,uploadCancelRef:{current:false}},
 notice:{setActionError:error=>{message=error?.message??''},setNoticeSafe:noop},
 sourceActions:{refreshAssets:noop,selectSourceVersion:noop}
 })
 if(resume)await actions.handleResumeUpload()
 else await actions.handleStartUpload()
 return {message,stored:JSON.stringify(localStorage)}
}
`

async function bundle(origin?: string) {
  const result = await build({
    configFile: false,
    define: origin
      ? {
          'process.env.NODE_ENV': '"test"',
          'process.env.NEXT_PUBLIC_COS_LOOPBACK_ORIGIN': JSON.stringify(origin),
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
export async function browserFlow(
  upload: Record<string, unknown>,
  direct: Record<string, unknown>,
  receipt: Record<string, unknown>,
) {
  const script = await bundle()
  const browser = await chromium.launch({ timeout: 10000 })
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    const events: string[] = []
    const writes: string[] = []
    let resume = false
    let downgrade = false
    let mismatch = false
    await page.route('**/*', async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      const path = url.pathname
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'PUT,POST',
        'access-control-allow-headers': '*',
      }
      const json = (body: unknown, status = 200) => route.fulfill({ status, headers, json: body })
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (url.href === 'https://web.test/')
        return route.fulfill({ contentType: 'text/html', body: '<main></main>' })
      const part = Number(url.searchParams.get('partNumber'))
      if (url.origin === 'https://platform.test') {
        const action = url.searchParams.get('action')
        events.push(action + String(part))
        if (action === 'prepare') return json({ direct })
        if (action === 'confirm')
          return json({
            ...receipt,
            partNumber: part,
            ...(part === 2
              ? { sha256: '3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282' }
              : {}),
          })
      }
      if (req.method() === 'PUT' && req.url() === direct.url) {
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
        if (!resume && events.includes('prepare2')) return json({ message: 'private' }, 403)
        return route.fulfill({ status: resume ? 412 : 200, headers })
      }
      if (url.origin !== 'https://web.test') return route.abort()
      if (path.endsWith('/source-readiness')) return json({})
      if (path.endsWith('/complete')) {
        events.push('complete')
        return json({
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
        if (path.includes('/parts/')) return json({ message: 'unexpected proxy' }, 400)
        events.push(path.split('/').at(-1) ?? '')
        return json({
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
      if (path.endsWith('/uploads')) return json({ status: 'ok', upload })
      return route.abort()
    })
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
    resume = true
    downgrade = true
    assert.ok((await studio(true)).message)
    assert.deepEqual(events.splice(0), ['grant'])
    downgrade = false
    mismatch = true
    assert.ok((await studio(true)).message)
    assert.deepEqual(events.splice(0), ['grant'])
    mismatch = false
    assert.equal((await studio(true)).stored, '{}')
    assert.deepEqual(events, ['grant', 'prepare2', 'put', 'confirm2', 'complete'])
    assert.deepEqual(writes.slice(3), ['abc|3|||', 'xyz|3|||', 'xyz|3|||'])
  } finally {
    await browser.close()
  }
}

export async function loopbackFlow(
  upload: Record<string, unknown>,
  direct: Record<string, unknown>,
  receipt: Record<string, unknown>,
) {
  const messages: string[] = []
  let origin = ''
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', origin)
      if (url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'business=synthetic' })
        return res.end('<main></main>')
      }
      if (req.method === 'PUT') {
        messages.push(
          [
            req.headers['content-length'],
            Buffer.concat(chunks).toString(),
            req.headers.cookie,
            req.headers.referer,
            req.headers['x-cos-forbid-overwrite'],
          ].join('|'),
        )
        return res.end()
      }
      const action = url.searchParams.get('action')
      if (action === 'prepare') {
        const target = new URL(String(direct.url))
        return res.end(
          JSON.stringify({ direct: { ...direct, url: origin + target.pathname + target.search } }),
        )
      }
      if (action === 'confirm') return res.end(JSON.stringify(receipt))
      return res.writeHead(404).end()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  try {
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    origin = 'http://127.0.0.1:' + address.port
    const script = await bundle(origin)
    const browser = await chromium.launch({ timeout: 10000 })
    try {
      const page = await browser.newPage({ serviceWorkers: 'block' })
      await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
      )
      await page.goto(origin)
      await page.addScriptTag({ content: script })
      const uploadGrant = {
        method: 'PUT',
        expiresAt: direct.expiresAt,
        url: origin + '/v1/cos/grants/g?sig=synthetic&transport=cos-direct-v1',
      }
      await page.evaluate((data) => (window as unknown as BrowserUpload).part(data), {
        ...upload,
        uploadGrant,
      })
      assert.deepEqual(messages, ['3|abc|||true'])
    } finally {
      await browser.close()
    }
  } finally {
    server.closeAllConnections()
    server.close()
  }
}
