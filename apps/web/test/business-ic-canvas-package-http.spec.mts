import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { voiceArchive, checkZip } from './business-ic-canvas-package-media.mts'
import type { CanvasProject } from '../lib/canvas-archive-types.ts'
import { asRecord, parseImportedCanvases } from '../lib/canvas-archive-wire.ts'
import type { WorkbenchDetail } from '../lib/workbench-model.ts'
import { buildPngScripts } from './business-ic-png-html-support.mts'
import { revokeEntitlement } from './support/permissions-web-api.mts'
import {
  openWorkspace,
  registerArchiveSuite,
  seedWorkspace,
  type ArchiveFixture,
} from './support/ui-ic-canvas-archive-fixture.mts'

const fixture = registerArchiveSuite({
  readThroughPlatform: true,
  email: 'canvas-package@example.test',
  accountName: '合成画布编辑者',
  workspaceName: '合成画布选择',
  canvasCount: 3,
  canvasName: (index) => '清晨场景 ' + index,
})
const fresh = '海边的新镜头'
const stamp = '2026-12-30T03:04:05.000Z'

async function openEntry(page: Page, base: string) {
  const url = base + '/canvas-selection.html'
  const scripts = await buildPngScripts()
  for (const [path, body] of scripts)
    await page.route(base + path, (route) => route.fulfill({ contentType: 'text/javascript', body }))
  await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto(url)
}

async function roundTrip(page: Page, { workspaceId, canvases }: ArchiveFixture) {
  const projectIds = [canvases[1]!.id, canvases[0]!.id]
  return page.evaluate(
    async ({ path, workspaceId, projectIds, exportedAt }) => {
      const { canvas, canvasPackage } = (await import(path)) as typeof import('../lib/business-api/ic.ts')
      const exported = await canvasPackage.exportCanvasPackage(workspaceId, { projectIds, exportedAt })
      if (!exported.ok) throw Error(exported.error.code)
      const manifest = exported.value
      const copies = await canvasPackage.importCanvasPackage(workspaceId, { package: manifest })
      if (!copies.ok) throw Error(copies.error.code)
      const duplicate = await canvasPackage.exportCanvasPackage(workspaceId, {
        projectIds: [projectIds[0]!, projectIds[0]!],
      })
      const all = await canvas.listCanvases(workspaceId)
      if (!all.ok) throw Error(all.error.code)
      return {
        timestamp: manifest.exportedAt,
        names: manifest.projects.map(({ project }) => project.title),
        ids: copies.value.map((item) => item.id),
        originalIds: manifest.projects.map(({ project }) => project.id),
        canOverwriteTitle: copies.value.map((item) => item.document.autoTitlePending),
        saved: all.value.map((item) => item.id),
        duplicate,
      }
    },
    { path: '/ic.js', workspaceId, projectIds, exportedAt: stamp },
  )
}

async function checkRevoked(page: Page, { account, services, workspaceId }: ArchiveFixture) {
  await revokeEntitlement(services.apiBase, account.cookie, workspaceId, 'ic')
  await page.goto(services.webBase + '/canvas-selection.html')
  const result = await page.evaluate(
    async ({ path, workspaceId }) => {
      const { canvasPackage } = (await import(path)) as typeof import('../lib/business-api/ic.ts')
      return canvasPackage.exportCanvasPackage(workspaceId)
    },
    { path: '/ic.js', workspaceId },
  )
  expect(result).toMatchObject({ ok: false, error: { status: 403 } })
  expect(result).not.toHaveProperty('value')
}

test('IC-001 正式页改名后独立 HTML 三选二，清单回导到正式页可重开，撤权后不可读', async ({ page }, info) => {
  const state = fixture()
  const { canvases, workspaceId, services } = state
  const original = canvases[0]!.id
  const imports: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/canvases/import')) imports.push(request.method())
  })
  await openWorkspace(page, state, workspaceId, original)
  await expect(page.getByTestId('canvas-name-input')).toHaveValue('清晨场景 1')
  await page.getByTestId('canvas-name-input').fill(fresh)
  await page.getByTestId('canvas-rename-button').click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '2')
  await openEntry(page, services.webBase)
  const result = await roundTrip(page, state)
  expect(result.names).toEqual(['清晨场景 2', fresh])
  expect(result.originalIds).toEqual([canvases[1]!.id, original])
  expect(result.timestamp).toBe(stamp)
  expect(result.canOverwriteTitle).toEqual([false, false])
  expect(result.duplicate).toMatchObject({ ok: false, error: { status: 400, code: 'INVALID_CANVAS_INPUT' } })
  expect(new Set(result.saved).size).toBe(5)
  expect(result.saved.sort()).toEqual([...canvases.map((item) => item.id), ...result.ids].sort())
  await openWorkspace(page, state, workspaceId, result.ids[1]!)
  await expect(page.getByTestId('canvas-name-input')).toHaveValue(fresh)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '1')
  await page.reload()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', result.ids[1]!)
  await expect(page.getByTestId('canvas-name-input')).toHaveValue(fresh)
  await expect(page.getByTestId('canvas-item')).toHaveCount(5)
  await page.screenshot({ path: info.outputPath('reopened.png'), fullPage: true })
  await checkRevoked(page, state)
  expect(imports).toEqual(['POST'])
})

function legacyInput() {
  const project = {
    id: 'legacy-1',
    title: '旧稿带媒体摘要',
    createdAt: stamp,
    updatedAt: stamp,
    nodes: [],
    connections: [],
    chatSessions: [
      { id: 'first', title: '保留标题', codexThreadId: 'synthetic', codexServiceId: 'synthetic' },
    ],
    activeChatId: 'first',
  }
  const image = { mimeType: 'image/png', bytes: 18 }
  const files = [
    { ...image, storageKey: 'explicit', path: 'files/first.png', sha256: 'a'.repeat(64) },
    { ...image, storageKey: 'fallback', path: 'files/second.png' },
  ]
  return {
    package: {
      app: 'infinite-canvas' as const,
      version: 3 as const,
      exportedAt: stamp,
      projects: [{ project, files }],
    },
    mediaDigests: { explicit: 'b'.repeat(64), fallback: 'c'.repeat(64) },
  }
}

function importLegacy(page: Page, workspaceId: string) {
  return page.evaluate(
    async ({ path, workspaceId, input }) => {
      const { canvasPackage } = (await import(path)) as typeof import('../lib/business-api/ic.ts')
      return canvasPackage.importCanvasPackage(workspaceId, input)
    },
    { path: '/ic.js', workspaceId, input: legacyInput() },
  )
}

async function inTwoTabs(page: Page, other: Page, workspace: string) {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const match = '**/canvases/import'
  await page.route(
    match,
    async (route) => {
      await pending
      await route.continue()
    },
    { times: 1 },
  )
  const incoming = page.waitForRequest(match)
  const first = importLegacy(page, workspace)
  try {
    expect((await incoming).postDataJSON()).toEqual(legacyInput())
    const repeated = await importLegacy(other, workspace)
    expect(repeated).toMatchObject({ ok: false, error: { code: 'CANVAS_PACKAGE_IMPORT_IN_PROGRESS' } })
  } finally {
    release()
  }
  return first
}

test('IC-001 跨标签导入旧稿只建一份，内联摘要优先、缺省补齐，重开后撤权禁止再次写入', async ({ page }) => {
  const state = fixture()
  const { workspace } = await seedWorkspace(state, '导入边界', 0)
  const { webBase, apiBase } = state.services
  const other = await page.context().newPage()
  await Promise.all([openEntry(page, webBase), openEntry(other, webBase)])
  const copies = await inTwoTabs(page, other, workspace)
  expect(copies.ok).toBe(true)
  if (!copies.ok) throw Error(copies.error.code)
  expect(copies.value).toHaveLength(1)
  const copy = copies.value[0]!
  expect(copy.id).not.toBe('legacy-1')
  expect(copy.document).toMatchObject({
    autoTitlePending: false,
    backgroundMode: 'lines',
    activeChatId: 'first',
    media: [{ sha256: 'a'.repeat(64) }, { sha256: 'c'.repeat(64) }],
  })
  expect(copy.document.chatSessions).toEqual([{ id: 'first', title: '保留标题' }])
  await other.reload()
  const reopened = await other.evaluate(
    async ({ path, workspaceId }) => {
      const { canvasPackage } = (await import(path)) as typeof import('../lib/business-api/ic.ts')
      return canvasPackage.exportCanvasPackage(workspaceId)
    },
    { path: '/ic.js', workspaceId: workspace },
  )
  if (!reopened.ok) throw Error(reopened.error.code)
  expect(reopened.value.projects).toHaveLength(1)
  expect(reopened.value.projects[0]?.project.id).toBe(copy.id)
  expect(reopened.value.projects[0]?.files).toEqual(copy.document.media)
  await revokeEntitlement(apiBase, state.account.cookie, workspace, 'ic')
  expect(await importLegacy(other, workspace)).toMatchObject({ ok: false, error: { status: 403 } })
})

async function submitZip(page: Page, bytes: Buffer) {
  await expect(page.getByTestId('archive-file-input')).toBeEnabled()
  await page.getByTestId('archive-file-input').setInputFiles({
    name: 'selected.zip',
    mimeType: 'application/zip',
    buffer: bytes,
  })
  await expect(page.getByTestId('archive-import-button')).toBeEnabled()
  const posted = page.waitForResponse('**/canvases/archive/import')
  await page.getByTestId('archive-import-button').click()
  const response = await posted
  const body = asRecord(await response.json())
  const report = asRecord(body?.report)
  expect(response.status(), JSON.stringify(report?.findings)).toBe(201)
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  expect(report?.ready).toBe(true)
  if (!Array.isArray(body?.canvases)) throw Error('未收到导入回执')
  const result = parseImportedCanvases(body.canvases, response.status())
  if (!result.ok) throw Error(result.error.code)
  return result.value
}

async function exportInHtml(page: Page, workspace: string, ids: string[]) {
  const url = new URL('/api/workbench/workspaces/' + workspace + '/workbenches/ic/projects', page.url())
  const scope = await page.request.get(url.href)
  expect(scope.status()).toBe(200)
  const detail = (await scope.json()) as WorkbenchDetail
  return page.evaluate(
    async ({ path, detail, ids }) => {
      const { canvas, canvasPackage } = (await import(path)) as typeof import('../lib/business-api/ic.ts')
      const list = await canvas.listCanvases(detail.workspace.id)
      if (!list.ok) throw Error(list.error.code)
      const items = ids.map((id) => list.value.find((item) => item.id === id)!)
      const output = await canvasPackage.exportCanvasSelectionArchive(detail, items)
      if (!output.ok) return output.error
      canvas.triggerBlobDownload(output.value.blob, output.value.fileName)
      return null
    },
    { path: '/ic.js', detail, ids },
  )
}

async function expectReopened(
  page: Page,
  state: ArchiveFixture,
  workspace: string,
  copy: CanvasProject,
  digests: Record<string, string>,
) {
  await openWorkspace(page, state, workspace, copy.id)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', copy.id)
  await page.reload()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '1')
  await expect(page.getByTestId('canvas-name-input')).toHaveValue(copy.name)
  await expect(page.getByTestId('canvas-item')).toHaveCount(5)
  await expect(page.getByTestId('canvas-node-count')).toHaveText('6')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('2')
  await expect(page.getByTestId('canvas-group-members')).toHaveText('track-0,note')
  const audio = page.getByTestId('board').locator('audio')
  await expect(audio).toHaveCount(4)
  await expect
    .poll(() =>
      audio.evaluateAll(
        (players: HTMLAudioElement[]) =>
          players.filter((player) => player.readyState > 0 && player.duration > 1 && !player.error).length,
      ),
    )
    .toBe(4)
  await expect(page.getByTestId('canvas-media-item')).toHaveCount(4)
  for (const [key, digest] of Object.entries(digests)) {
    const row = page.getByTestId('canvas-media-item').and(page.locator('[data-storage-key="' + key + '"]'))
    await expect(row).toHaveAttribute('data-sha256', digest)
  }
}

test('IC-001 三选二同路径媒体导出为一个 ZIP，正式页一次导回并逐个重开', async ({ page }, info) => {
  const state = fixture()
  const {
    workspace,
    ids: [initialId],
  } = await seedWorkspace(state, '画布多选归档', 1)
  await openWorkspace(page, state, workspace, initialId)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', initialId!)
  const original = await voiceArchive(1)
  const edited = await voiceArchive(2)
  const [first] = await submitZip(page, original.bytes)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', first!.id)
  const [second] = await submitZip(page, edited.bytes)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', second!.id)
  await page.getByTestId('canvas-name-input').fill(fresh)
  await page.getByTestId('canvas-rename-button').click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '2')
  await openEntry(page, state.services.webBase)
  const ids = [second!.id, first!.id]
  const download = page.waitForEvent('download')
  expect(await exportInHtml(page, workspace, ids)).toBeNull()
  const saved = await download
  expect(saved.suggestedFilename()).toBe('canvases.zip')
  const bytes = await readFile(await saved.path())
  const expected = [edited.digests, original.digests]
  await checkZip(bytes, ids, expected)
  await saved.saveAs(info.outputPath('canvases.zip'))
  await openWorkspace(page, state, workspace, second!.id)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', second!.id)
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/canvases/archive/import')) requests.push(request.method())
  })
  const copies = await submitZip(page, bytes)
  expect(copies.map((item) => item.name)).toEqual([fresh, first!.name])
  expect(new Set([...ids, ...copies.map((item) => item.id)]).size).toBe(4)
  for (const [index, copy] of copies.entries())
    await expectReopened(page, state, workspace, copy, expected[index]!)
  expect(requests).toEqual(['POST'])
  await page.screenshot({ path: info.outputPath('zip-reopened.png'), fullPage: true })
})

test('IC-001 正式页与独立 HTML 同时导入同一 ZIP，改名不产生第二份', async ({ page }) => {
  const state = fixture()
  const { workspace } = await seedWorkspace(state, '归档跨窗口', 0)
  const other = await page.context().newPage()
  await openWorkspace(page, state, workspace)
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await openEntry(other, state.services.webBase)
  const { bytes } = await voiceArchive(8)
  const match = '**/canvases/archive/import'
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    match,
    async (route) => {
      await pending
      await route.continue()
    },
    { times: 1 },
  )
  const writes: string[] = []
  page.context().on('request', (request) => {
    if (request.url().endsWith('/canvases/archive/import')) writes.push(request.method())
  })
  const incoming = page.waitForRequest(match)
  const first = submitZip(page, bytes)
  const repeated = await (async () => {
    try {
      await incoming
      return await other.evaluate(
        async ({ path, workspace, encoded }) => {
          const { canvas } = (await import(path)) as typeof import('../lib/business-api/ic.ts')
          const archive = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0))
          return canvas.importCanvasArchive(workspace, { name: 'renamed.zip', bytes: archive })
        },
        { path: '/ic.js', workspace, encoded: bytes.toString('base64') },
      )
    } finally {
      release()
    }
  })()
  expect(await first).toHaveLength(1)
  expect(repeated).toMatchObject({
    ok: false,
    error: { status: 409, code: 'CANVAS_PACKAGE_IMPORT_IN_PROGRESS' },
  })
  expect(writes).toEqual(['POST'])
  await page.reload()
  await expect(page.getByTestId('canvas-item')).toHaveCount(1)
})

test('IC-001 最后一份 ZIP 在途撤权，拒绝整包下载且不补发', async ({ page }) => {
  const state = fixture()
  const { workspace, ids } = await seedWorkspace(state, '归档在途撤权', 2)
  await openEntry(page, state.services.webBase)
  const downloads: string[] = []
  const reads: string[] = []
  page.on('download', (file) => downloads.push(file.suggestedFilename()))
  await page.route('**/canvases/*/archive', async (route) => {
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    const id = route.request().url().split('/').at(-2)!
    reads.push(id)
    if (id === ids[1]) await revokeEntitlement(state.services.apiBase, state.account.cookie, workspace, 'ic')
    await route.fulfill({ response })
  })
  expect(await exportInHtml(page, workspace, ids)).toMatchObject({ status: 403 })
  expect(reads).toEqual(ids)
  expect(downloads).toEqual([])
})
