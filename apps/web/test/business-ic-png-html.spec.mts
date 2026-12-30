import { expect, test } from '@playwright/test'
import { readZipEntry } from '../lib/manuscript-zip.ts'
import { node } from './business-ic-canvas-offline.mts'
import {
  appendPngInPage,
  buildPngScenario,
  buildPngScripts,
  installPngScenarioRoute,
  pngArchive as archive,
  pngBoard as board,
  pngSite as site,
  pngTarget as target,
} from './business-ic-png-html-support.mts'

let scripts: Map<string, string>
test.beforeAll(async () => {
  scripts = await buildPngScripts()
})

test('IC-003 HTML 非法原件地址和授权目标在取件或写入前拒绝', async ({ page }) => {
  const calls: string[] = []
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === site && request.method() === 'GET') {
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
      const js = scripts.get(url.pathname)
      if (js) return route.fulfill({ contentType: 'text/javascript', body: js })
    }
    calls.push(request.method() + ' ' + url.href)
    return route.abort()
  })
  await page.goto(site)
  const photo = { ...node, metadata: { ...node.metadata, storageKey: 'pic.png' } }
  const canvas = { ...board, document: { ...board.document, nodes: [photo] } }
  const rejected = await page.evaluate(
    async ({ path, canvas, photo, target, archive }) => {
      const { canvasPng } = (await import(path)) as typeof import('../lib/business-api/ic.ts')
      const signal = new AbortController().signal
      const preview = archive + '/media/preview?version=3&nodeId=pic'
      const { workspaceId, projectId } = target
      const invalid = { ...canvas, id: 'c+1' }
      const attempts = {
        workspace: canvasPng.verifyOriginal(canvas, photo, preview.replace('w%3A1', 'w%201'), signal, 'w 1'),
        canvas: canvasPng.verifyOriginal(
          invalid,
          photo,
          preview.replace('c%3A1', 'c%2B1'),
          signal,
          workspaceId,
        ),
        otherWorkspace: canvasPng.verifyOriginal(canvas, photo, preview, signal, 'w:2'),
        external: canvasPng.verifyOriginal(
          canvas,
          photo,
          'https://other.invalid' + preview,
          signal,
          workspaceId,
        ),
        grantWorkspace: canvasPng.grant('w 1', canvas, photo, projectId, signal),
        grantCanvas: canvasPng.grant(workspaceId, invalid, photo, projectId, signal),
        grantProject: canvasPng.grant(workspaceId, canvas, photo, 'p+1', signal),
      }
      const results = await Promise.allSettled(Object.values(attempts))
      return Object.keys(attempts).filter((_, i) => results[i]?.status === 'rejected')
    },
    { path: '/ic.js', canvas, photo, target, archive },
  )
  expect(calls).toEqual([])
  expect(rejected).toEqual([
    'workspace',
    'canvas',
    'otherWorkspace',
    'external',
    'grantWorkspace',
    'grantCanvas',
    'grantProject',
  ])
})

for (const count of [1, 2]) {
  test(
    count === 1
      ? 'IC-003 HTML 原件追加一次并按新版画布核验授权'
      : 'IC-003 HTML 脏稿先保存，ZIP 追加丢回执只回读一次再授权',
    async ({ page }) => {
      const scenario = await buildPngScenario(count)
      const { dirty } = scenario
      const { calls, uploads } = await installPngScenarioRoute(page, scripts, scenario)
      await page.goto(site)
      const result = await appendPngInPage(page, scenario)
      expect(result).toEqual({
        versions: dirty ? [4] : [],
        fresh: scenario.next,
        original: { assetId: 'asset', versionId: 'v1' },
        copy: { assetId: 'asset0', versionId: 'v7' },
      })
      const path = archive + '/media/png?expectedVersion=' + scenario.saved.version + '&sourceNodeId=pic'
      expect(calls).toEqual([
        ...(dirty
          ? [
              ['PUT', archive + '/document', { expectedVersion: 3, document: scenario.snapshot }],
              ['POST', path, 'application/zip'],
              ['GET', archive, null],
            ]
          : [
              [
                'POST',
                path + '&nodeId=tile0&x=12&y=-1.234568&sha256=' + scenario.items[0]!.sha256,
                'image/png',
              ],
            ]),
        ['GET', scenario.preview, 'bytes=0-11'],
        [
          'POST',
          scenario.refs,
          {
            versionId: 'v7',
            sourceCanvas: { canvasId: 'c:1', version: scenario.next.version, nodeId: 'tile0' },
          },
        ],
      ])
      expect(uploads).toHaveLength(1)
      if (!dirty) {
        expect(uploads[0]!.equals(scenario.bytes[0]!)).toBe(true)
        return
      }
      const zip = new Uint8Array(uploads[0]!)
      const manifest = await readZipEntry(zip, 'manifest.json', 4096)
      expect(JSON.parse(new TextDecoder().decode(manifest))).toEqual({ items: scenario.items })
      for (const [index, data] of scenario.bytes.entries()) {
        const part = await readZipEntry(zip, index + '.png', 1024 * 1024)
        expect(part && data.equals(part)).toBe(true)
      }
    },
  )
}
