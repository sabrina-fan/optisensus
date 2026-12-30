import { execFileSync } from 'node:child_process'
import type { Page } from '@playwright/test'
import { ffmpegPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { syntheticExternalAudio } from '../../api/test/support/sound-http-fixtures.mts'
import { buildPanel } from './business-fields-shared-mount.mts'

export const origin = 'https://workbench.test'
export const base = '/api/workbench/workspaces/ws/workbenches/cy/projects/p/assets'
const previewDir = '../app/workbench/[workbench]/projects/[projectId]/preview'
const personal = '/api/workbench/workspaces/ws/workbenches/ic/personal-assets'
export const shell = { contentType: 'text/html', body: '<meta charset="utf-8"><div id="root"></div>' }

export function videoBytes() {
  return execFileSync(
    ffmpegPathForTests(),
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=12:duration=1',
      '-c:v',
      'libvpx',
      '-f',
      'webm',
      'pipe:1',
    ],
    { timeout: 15000 },
  )
}

function photoBytes() {
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="48"><rect width="96" height="48" fill="teal"/></svg>',
  )
}

const proxyEntry = `
  import '@optisensus/ui/tokens.css'
  import '@optisensus/ui/styles.css'
  import { createRoot } from 'react-dom/client'
  import { usePreviewLifecycle } from '${previewDir}/use-preview-lifecycle.ts'
  import { PreviewPlayer } from '${previewDir}/PreviewPlayerPanel.tsx'
  function Panel() {
    const { preview, runEnsure } = usePreviewLifecycle({
      base: '${base}', assetId: 'clip', versionId: 'v1', canWrite: true, setBusy() {},
    })
    return <><button onClick={runEnsure}>获取代理</button>{preview && <PreviewPlayer preview={preview} />}</>
  }
  createRoot(document.getElementById('root')).render(<Panel />)
`

function readyPreview(url: string) {
  return {
    state: 'ready',
    recipe: { id: 'test', width: 320, height: 180, fps: 12 },
    playback: { method: 'GET', url, expiresAt: '2030-01-01T00:00:00Z' },
    source: {
      width: 640,
      height: 360,
      rotation: 0,
      timeBaseNumerator: 1,
      timeBaseDenominator: 12,
      frameRateNumerator: 12,
      frameRateDenominator: 1,
      durationSeconds: '1',
      endConfirmed: true,
    },
    proxy: {
      width: 320,
      height: 180,
      durationSeconds: '1',
      timeBaseNumerator: 1,
      timeBaseDenominator: 1000,
      contentType: 'video/webm',
    },
    cache: { hit: false, scopeHash: 'test' },
    coverage: { gaps: [], warnings: [], sourceSeconds: '1', proxySeconds: '1' },
    export: { usesOriginal: true, sourceVersionId: 'v1', proxyVersionId: 'v2' },
  }
}

export async function setupProxyPanel(page: Page) {
  const mount = await buildPanel(page, proxyEntry)
  const bytes = videoBytes()
  const url = 'https://media.test/proxy/v2?sig=synthetic'
  const writes: unknown[] = []
  const reads: string[] = []
  await page.route('**/*', (route) => {
    const request = route.request()
    if (request.url() === origin + '/') return route.fulfill(shell)
    if (request.method() === 'POST' && request.url() === origin + base + '/clip/versions/v1/preview') {
      writes.push(request.postDataJSON())
      if (writes.length === 1)
        return route.fulfill({ status: 202, json: { status: 'pending', preview: { state: 'pending' } } })
      return route.fulfill({ json: { status: 'ok', preview: readyPreview(url) } })
    }
    reads.push(request.method() + ' ' + request.url())
    if (request.url() === url) return route.fulfill({ contentType: 'video/webm', body: bytes })
    return route.abort()
  })
  return { mount, url, writes, reads }
}

function originalAudioEntry() {
  return `
    import { createRoot } from 'react-dom/client'
    import { OriginalMedia } from '${previewDir}/OriginalMedia.tsx'
    import { loadEntryPreviews } from '../lib/personal-assets-previews.ts'
    import { PersonalAssetPreview } from '../app/workbench/personal-assets/PersonalAssetPreview.tsx'
    const asset = { id: 'clip', name: '授权原件', currentVersion: { contentType: 'audio/wav' } }
    const items = ['current', 'stale'].map(id => ({ id, kind: 'audio', assetVersionId: 'v2', file: {} }))
    loadEntryPreviews('${personal}', items).then(previews =>
      createRoot(document.getElementById('root')).render(<>
        <OriginalMedia base="${base}" asset={asset} versionId="v2" />
        {items.map(entry => <PersonalAssetPreview key={entry.id} entry={entry} previews={previews} />)}
      </>))
  `
}

export async function setupOriginalAudio(page: Page) {
  const mount = await buildPanel(page, originalAudioEntry())
  const writes: unknown[] = []
  const reads: string[] = []
  const original = base + '/clip/versions/v2/read-grants'
  const current = personal + '/entries/current/read-grants'
  const stale = personal + '/entries/stale/read-grants'
  await page.route('**/*', (route) => {
    const request = route.request()
    if (request.url() === origin + '/') return route.fulfill(shell)
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST' && [current, stale, original].includes(path)) {
      writes.push([request.url(), request.postDataJSON()])
      const entryId = path === original ? 'clip' : path === current ? 'current' : 'stale'
      const grant = {
        grantId: 'grant-' + entryId,
        entryId,
        purpose: 'preview',
        method: 'GET',
        versionId: path === stale ? 'v1' : 'v2',
        expiresAt: '2030-01-01T00:00:00Z',
        url: 'https://media.test/' + entryId,
      }
      return route.fulfill({ json: { status: 'ok', grant } })
    }
    reads.push(request.method() + ' ' + request.url())
    if (request.url().startsWith('https://media.test/'))
      return route.fulfill({ contentType: 'audio/wav', body: syntheticExternalAudio() })
    return route.abort()
  })
  return { mount, original, current, stale, writes, reads }
}

function personalMediaEntry() {
  return `
    import '@optisensus/ui/tokens.css'
    import '@optisensus/ui/styles.css'
    import { createRoot } from 'react-dom/client'
    import { loadEntryPreviews } from '../lib/personal-assets-previews.ts'
    import { PersonalAssetPreview } from '../app/workbench/personal-assets/PersonalAssetPreview.tsx'
    const entries = [
      { id: 'cover', kind: 'image', title: 'cover', assetVersionId: 'v2', file: { width: 96, height: 48 } },
      { id: 'voice', kind: 'audio', title: 'voice', assetVersionId: 'v2', file: {} },
      { id: 'clip', kind: 'video', title: 'clip', assetVersionId: 'v2', file: {} },
    ]
    loadEntryPreviews('${personal}', entries).then(previews =>
      createRoot(document.getElementById('root')).render(entries.map(entry =>
        <PersonalAssetPreview key={entry.id} entry={entry} previews={previews} />)))
  `
}

function personalMediaFiles() {
  return [
    { id: 'cover', kind: 'image', contentType: 'image/svg+xml', body: photoBytes() },
    { id: 'voice', kind: 'audio', contentType: 'audio/wav', body: syntheticExternalAudio() },
    { id: 'clip', kind: 'video', contentType: 'video/webm', body: videoBytes() },
  ].map((file) => ({
    ...file,
    endpoint: origin + personal + '/entries/' + file.id + '/read-grants',
    url: 'https://media.test/personal/' + file.id + '?version=v2&sig=synthetic',
  }))
}

export async function setupPersonalMedia(page: Page) {
  const mount = await buildPanel(page, personalMediaEntry())
  const files = personalMediaFiles()
  const writes: unknown[] = []
  const reads: string[] = []
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = request.url()
    if (url === origin + '/') return route.fulfill(shell)
    const source = files.find((item) => item.endpoint === url)
    if (source && request.method() === 'POST') {
      writes.push([url, request.postDataJSON()])
      return route.fulfill({
        json: {
          status: 'ok',
          grant: {
            grantId: 'grant-' + source.id,
            entryId: source.id,
            purpose: 'preview',
            method: 'GET',
            versionId: 'v2',
            expiresAt: '2030-01-01T00:00:00Z',
            url: source.url,
          },
        },
      })
    }
    reads.push(request.method() + ' ' + url)
    const file = files.find((item) => item.url === url)
    if (file && request.method() === 'GET')
      return route.fulfill({ contentType: file.contentType, body: file.body })
    return route.abort()
  })
  return { mount, files, writes, reads }
}

function originalWorkbenchesEntry() {
  return `
    import '@optisensus/ui/tokens.css'
    import '@optisensus/ui/styles.css'
    import { createRoot } from 'react-dom/client'
    import { OriginalMedia } from '${previewDir}/OriginalMedia.tsx'
    import { previewBasePath } from '../lib/preview-client.ts'
    const items = [
      ['ic', 'cover', 'image/svg+xml'],
      ['jm', 'voice', 'audio/wav'],
      ['cy', 'clip', 'video/webm'],
    ]
    createRoot(document.getElementById('root')).render(items.map(([bench, id, contentType]) =>
      <section key={id}>
        <OriginalMedia base={previewBasePath('ws', bench, 'p')}
          asset={{ id, name: id, currentVersion: { contentType } }} versionId="v2" />
      </section>))
  `
}

function originalWorkbenchFiles() {
  return [
    { id: 'cover', bench: 'ic', button: '查看原图', contentType: 'image/svg+xml', body: photoBytes() },
    {
      id: 'voice',
      bench: 'jm',
      button: '查看音频',
      contentType: 'audio/wav',
      body: syntheticExternalAudio(),
    },
    { id: 'clip', bench: 'cy', button: '查看原片', contentType: 'video/webm', body: videoBytes() },
  ].map((file) => ({
    ...file,
    endpoint:
      origin +
      '/api/workbench/workspaces/ws/workbenches/' +
      file.bench +
      '/projects/p/assets/' +
      file.id +
      '/versions/v2/read-grants',
    url: 'https://media.test/' + file.id + '?version=v2&sig=' + file.bench,
  }))
}

export async function setupOriginalWorkbenches(page: Page) {
  const mount = await buildPanel(page, originalWorkbenchesEntry())
  const files = originalWorkbenchFiles()
  const writes: unknown[] = []
  const reads: string[] = []
  let denied = false
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = request.url()
    if (url === origin + '/') return route.fulfill(shell)
    const source = files.find((item) => item.endpoint === url)
    if (source && request.method() === 'POST') {
      writes.push([url, request.postDataJSON()])
      if (denied) return route.fulfill({ status: 403, json: { message: '无权读取原件' } })
      return route.fulfill({ json: { status: 'ok', grant: { url: source.url } } })
    }
    reads.push(request.method() + ' ' + url)
    const file = files.find((item) => item.url === url)
    if (file && request.method() === 'GET')
      return route.fulfill({ contentType: file.contentType, body: file.body })
    return route.abort()
  })
  return { mount, files, writes, reads, deny: () => (denied = true) }
}
