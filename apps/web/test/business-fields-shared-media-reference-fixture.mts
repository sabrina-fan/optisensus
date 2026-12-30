import { createHash } from 'node:crypto'
import type { BrowserContext, Page } from '@playwright/test'
import { syntheticExternalAudio } from '../../api/test/support/sound-http-fixtures.mts'
import { buildPanel } from './business-fields-shared-mount.mts'
import { base, origin, shell, videoBytes } from './business-fields-shared-media-fixture.mts'

function iconBytes() {
  return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"/>')
}

const bundleShelfEntry = `
  import { createRoot } from 'react-dom/client'
  import { BundleShelf } from '../app/workbench/bundles/BundleShelf.tsx'
  const detail = { workspace: { id: 'ws' }, workbench: 'cy', canWrite: false }
  createRoot(document.getElementById('root')).render(<BundleShelf detail={detail} />)
`

export async function setupBundleShelf(page: Page) {
  const mount = await buildPanel(page, bundleShelfEntry)
  const directory = origin + '/api/workbench/workspaces/ws/workbenches/cy/bundles'
  const files = [
    { key: 'cover', contentType: 'image/svg+xml', body: iconBytes() },
    { key: 'audio', contentType: 'audio/wav', body: syntheticExternalAudio() },
    { key: 'preview', contentType: 'video/webm', body: videoBytes() },
  ]
  const item = {
    id: 'bnd_11111111-1111-4111-8111-111111111111',
    title: '合成样片',
    key: 'test',
    source: 'cy',
    kind: 'style',
    visibility: 'shared',
    version: 1,
    revision: 1,
    mediaCount: files.length,
    payload: {},
    media: files.map(({ key, contentType, body }) => ({
      key,
      contentType,
      bytes: body.length,
      sha256: createHash('sha256').update(body).digest('hex'),
    })),
  }
  const detail = directory + '/' + item.id
  const reads = new Set<string>()
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = request.url()
    if (request.method() === 'GET') {
      if (url === origin + '/') return route.fulfill(shell)
      if (url === directory) return route.fulfill({ json: { items: [item], canWrite: false } })
      if (url === detail) return route.fulfill({ json: { item } })
      const file = files.find((candidate) => url === detail + '/media/' + candidate.key)
      if (file) {
        reads.add(file.key)
        return route.fulfill({ contentType: file.contentType, body: file.body })
      }
    }
    reads.add(request.method() + ' ' + url)
    return route.abort()
  })
  return { mount, detail, reads }
}

function draftReferencesEntry(drafts: string) {
  return `
    import '@optisensus/ui/tokens.css'
    import '@optisensus/ui/styles.css'
    import { createRoot } from 'react-dom/client'
    import { DraftReferences } from '../app/workbench/draft/DraftReferences.tsx'
    import { useDraftStore } from '../lib/draft-store.ts'
    import { createDraftActions } from '../lib/draft-actions.ts'
    const draft = {
      draftId: 'd1',
      references: [{ assetId: 'clip', referenceId: 'ref1', state: 'active', publishable: true }],
      authorization: { playbackPaused: false, downloadPaused: false },
    }
    function Panel() {
      const store = useDraftStore()
      const actions = createDraftActions(store, '${drafts}', '${base}')
      return <DraftReferences draft={draft} assets={[{ assetId: 'clip', name: '合成片段' }]}
        busyKey={store.busyKey} grant={store.grant}
        onGrant={(id, kind) => actions.grant(draft.draftId, id, kind)} />
    }
    createRoot(document.getElementById('root')).render(<Panel />)
  `
}

export async function setupDraftReferences(page: Page, context: BrowserContext) {
  const drafts = '/api/workbench/workspaces/ws/workbenches/cy/projects/p/drafts'
  const mount = await buildPanel(page, draftReferencesEntry(drafts))
  const playback = origin + drafts + '/d1/playback-grants'
  const download = origin + drafts + '/d1/download-grants'
  const previewUrl = 'https://media.test/clip/v2?sig=preview'
  const transferUrl = 'https://media.test/clip/v2?sig=transfer'
  const calls: unknown[] = []
  // 新标签页的首个请求必须在浏览器上下文拦截。
  await context.route('**/*', (route) => {
    const request = route.request()
    const url = request.url()
    if (url === origin + '/') return route.fulfill(shell)
    if (request.method() === 'POST' && (url === playback || url === download)) {
      calls.push(['POST', url, request.postDataJSON()])
      const grant = {
        referenceId: 'ref1',
        versionId: 'v2',
        method: 'GET',
        expiresAt: '2030-01-01T00:00:00Z',
        purpose: url === playback ? 'preview' : 'transfer',
        url: url === playback ? previewUrl : transferUrl,
      }
      return route.fulfill({ json: { status: 'ok', grant } })
    }
    calls.push([request.method(), url])
    if (url === previewUrl || url === transferUrl)
      return route.fulfill({
        contentType: 'text/plain',
        body: url === previewUrl ? 'preview-v2' : 'transfer-v2',
      })
    return route.abort()
  })
  return { mount, playback, download, previewUrl, transferUrl, calls }
}
