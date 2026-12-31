import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { batchSuite, independent, projects } from './support/ic-canvas-batch.mts'
import {
  doubleSubmit,
  openWorkspace,
  showLibraryPane,
  signInAs,
} from './support/ui-ic-canvas-archive-fixture.mts'
import { createSessionAccount, inviteMember } from './support/permissions-web-api.mts'
import { voiceArchive } from './business-ic-canvas-package-media.mts'
import { validPackage } from '../lib/ic/canvas/canvas-package-format.ts'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'

const fixture = batchSuite('manifest', 1)
async function prepare(page: Page) {
  const state = fixture()
  await independent(page, state)
  for (const seed of [5, 6]) {
    const { bytes } = await voiceArchive(seed)
    await page
      .getByTestId('archive-file-input')
      .setInputFiles({ name: 'voice.zip', mimeType: 'application/zip', buffer: bytes })
    await page.getByTestId('archive-import-button').click()
    await expect(page.locator('input[data-batch-id]')).toHaveCount(seed - 3)
  }
  for (const item of await page.locator('input[data-batch-id]').all()) {
    if ((await item.getAttribute('data-batch-id')) !== state.canvases[0]!.id) await item.check()
  }
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const value: unknown = JSON.parse(await readFile(await (await pending).path(), 'utf8'))
  if (!validPackage(value)) throw Error('无效导出')
  expect(value.projects).toHaveLength(2)
  return value
}

async function standalone(page: Page) {
  const { services, workspaceId } = fixture()
  const base = services.webBase
  const scope = await page.request.get(
    base + '/api/workbench/workspaces/' + workspaceId + '/workbenches/ic/projects',
  )
  const entry = fileURLToPath(new URL('../lib/ic/canvas/manifest.ts', import.meta.url))
  const built = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, formats: ['es'], fileName: () => 'manifest.js' } },
  })
  for (const bundle of Array.isArray(built) ? built : [built]) {
    if (!('output' in bundle)) continue
    for (const chunk of bundle.output)
      if (chunk.type === 'chunk')
        await page.route(base + '/' + chunk.fileName, (r) =>
          r.fulfill({ contentType: 'text/javascript', body: chunk.code }),
        )
  }
  const html = await readFile(new URL('./support/ic-manifest.html', import.meta.url), 'utf8')
  await page.route(base + '/ic-manifest.html', (r) => r.fulfill({ contentType: 'text/html', body: html }))
  await page.goto(base + '/ic-manifest.html#' + encodeURIComponent(await scope.text()))
}

async function choose(page: Page, value: unknown) {
  await page.getByLabel('选择 JSON 清单').setInputFiles({
    name: 'projects.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(value)),
  })
}

type Manifest = Awaited<ReturnType<typeof prepare>>
async function recover(
  page: Page,
  manifest: Manifest,
  source: Manifest['projects'][number],
  base: string,
  { view, info }: { view: string; info: TestInfo },
) {
  const requests: string[] = []
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.url() === base) requests.push('list')
    if (r.url() === base + '/import') {
      requests.push('import')
      writes.push(r.postData()!)
    }
  })
  await choose(page, { ...manifest, version: 2 })
  await expect(page.getByText('仅支持 v3 JSON 清单')).toBeVisible()
  await choose(page, { ...manifest, projects: [{ ...source, files: [] }] })
  await expect(page.getByText(/缺少媒体/u).first()).toBeVisible()
  await choose(page, manifest)
  const radio = page.getByRole('radio', { name: /合成配音 6/u })
  await radio.check()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  expect(writes).toHaveLength(0)
  await choose(page, manifest)
  await radio.check()
  const save = page.getByRole('button', { name: '导入副本', exact: true })
  await save.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath(view + '-selection.png') })
  await page.route(
    base + '/import',
    async (route) => {
      const response = await route.fetch()
      expect(response.status(), await response.text()).toBe(201)
      await route.abort()
    },
    { times: 1 },
  )
  await doubleSubmit(save)
  await expect(page.getByText(/未收到有效回执/u)).toBeVisible()
  expect(writes).toHaveLength(1)
  const response = page.waitForResponse(base + '/import')
  await doubleSubmit(save)
  const result = await response
  const body = asRecord(await result.json())
  if (!Array.isArray(body?.canvases)) throw Error('缺少回执')
  const copy = parseCanvas(body.canvases[0])!
  expect(copy.name).toBe('合成配音 6')
  expect(copy.document.nodes).toEqual(source.project.nodes)
  expect(copy.document.edges).toEqual(source.project.connections)
  expect(copy.document.media).toEqual(source.files)
  expect(writes).toEqual([writes[0], writes[0]])
  expect(requests.slice(requests.indexOf('import'), requests.lastIndexOf('import'))).toContain('list')
  return copy
}

async function checkAudio(
  page: Page,
  copy: Awaited<ReturnType<typeof recover>>,
  source: Manifest['projects'][number],
  base: string,
) {
  const audio = copy.document.nodes.filter((n) => n.type === 'audio')
  expect(audio).toHaveLength(4)
  for (const node of audio) {
    const response = await page.request.get(
      base + '/' + copy.id + '/media/preview?version=1&nodeId=' + node.id,
    )
    expect(response.status()).toBe(200)
    const digest = createHash('sha256')
      .update(await response.body())
      .digest('hex')
    expect(digest).toBe(source.files.find((file) => file.storageKey === node.metadata.storageKey)?.sha256)
  }
}

test('IC-MANIFEST-IMPORT 独立 HTML、项目页、画布库核对同一清单，回执丢失只重放原单', async ({
  page,
}, info) => {
  const state = fixture()
  const ws = state.workspaceId
  const manifest = await prepare(page)
  const source = manifest.projects.find((item) => item.project.title === '合成配音 6')!
  const base = state.services.webBase + '/api/ic/canvas/' + ws + '/canvases'
  const original = (await (await page.request.get(base + '/' + source.project.id)).json()) as unknown
  let count = 3
  for (const view of ['html', 'projects', 'sidebar']) {
    if (view === 'html') await standalone(page)
    if (view === 'projects') await projects(page, state)
    if (view === 'sidebar') {
      await openWorkspace(page, state, ws, source.project.id)
      await showLibraryPane(page)
    }
    if (view !== 'html') await page.getByText('导入 JSON 清单', { exact: true }).click({ timeout: 6000 })
    await expect(page.getByRole('link', { name: '导入历史工程' })).toHaveAttribute(
      'href',
      '/history-import' + (view === 'html' ? '/index.html' : '') + '?workspaceId=' + ws + '&workbench=ic',
    )
    const badFiles = source.files.map((file, i) => (i === 0 ? { ...file, sha256: '0'.repeat(64) } : file))
    await choose(page, { ...manifest, projects: [{ ...source, files: badFiles }] })
    await page.getByRole('radio', { name: /合成配音 6/u }).check()
    await page.getByRole('button', { name: '导入副本', exact: true }).click()
    await expect(page.getByText(/源媒体缺失或摘要不符/u)).toBeVisible()
    const copy = await recover(page, manifest, source, base, { view, info })
    const open = page.getByRole('link', { name: '打开副本' })
    await expect(open).toBeVisible()
    await open.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(view + '.png') })
    await open.click()
    await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', copy.id)
    await page.reload()
    await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', copy.id)
    await expect(page.getByTestId('canvas-media-item')).toHaveCount(4)
    expect(await (await page.request.get(base + '/' + source.project.id)).json()).toEqual(original)
    await checkAudio(page, copy, source, base)
    const list = asRecord(await (await page.request.get(base)).json())
    expect(list?.canvases).toHaveLength(++count)
  }
})

test('IC-MANIFEST-IMPORT 只读账户看不到清单和历史工程导入', async ({ page }) => {
  const state = fixture()
  const base = state.services.apiBase
  const viewer = await createSessionAccount(base, 'read-manifest@example.test', '只读')
  await inviteMember(base, state.account.cookie, state.workspaceId, viewer.email, 'viewer')
  await signInAs(page, state, viewer)
  await projects(page, state)
  await expect(page.locator('input[data-batch-id]').first()).toBeVisible()
  await expect(page.getByText('导入 JSON 清单')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '导入历史工程' })).toHaveCount(0)
})
