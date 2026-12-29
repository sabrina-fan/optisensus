import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseImportArchive } from '../../api/src/imports/index.ts'
import { addPrimitive } from '../app/ic-005/director-lab/primitives.ts'
import { defaultProject } from '../app/ic-005/director-lab/project.ts'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'
import { create, owner, type Owner } from './support/ic-005-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'

test.use({ viewport: { width: 1600, height: 1100 }, trace: 'off' })

const formats = [
  { aspect: '16:9', width: 1280, height: 720 },
  { aspect: '1908:802', width: 1908, height: 802 },
] as const
type Format = (typeof formats)[number]

async function seedScene(user: Owner) {
  const canvas = await create(user, '合成立方体', true)
  const { document } = canvas
  document.nodes = document.nodes.slice(0, 1)
  document.media = []
  document.nodes[0]!.metadata.directorProject = addPrimitive(
    { ...defaultProject(), assets: [], objects: [] },
    'box',
    'box_1',
  )
  const response = await fetch(user.base + '/' + canvas.id + '/document', {
    method: 'PUT',
    headers: user.headers,
    body: JSON.stringify({ expectedVersion: canvas.version, document }),
  })
  expect(response.status).toBe(200)
  return canvas
}

async function readShot(user: Owner, id: string, format: Format) {
  const response = await fetch(user.base + '/' + id, { headers: user.headers })
  expect(response.status).toBe(200)
  const canvas = parseCanvas(asRecord(await response.json())?.canvas)
  assert.ok(canvas)
  const { nodes, edges, media } = canvas.document
  expect(nodes).toHaveLength(2)
  const image = nodes.find((node) => node.type === 'image')
  assert.ok(image)
  expect(edges).toMatchObject([{ fromNodeId: 'left', toNodeId: image.id, toPortId: 'in' }])
  const meta = image.metadata
  expect(meta).toMatchObject({
    sourceNodeId: 'left',
    cameraId: 'cam_3',
    cameraIndex: 3,
    cameraAspectRatio: format.aspect,
    naturalWidth: format.width,
    naturalHeight: format.height,
  })
  assert.ok(typeof meta.dataUrl === 'string' && meta.dataUrl.startsWith('data:image/png;base64,'))
  const bytes = Buffer.from(meta.dataUrl.slice('data:image/png;base64,'.length), 'base64')
  expect(bytes.readUInt32BE(16)).toBe(format.width)
  expect(bytes.readUInt32BE(20)).toBe(format.height)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  expect(meta.sha256).toBe(sha256)
  const file = { storageKey: meta.storageKey, sha256 }
  expect(media).toMatchObject([{ ...file, mimeType: 'image/png', bytes: bytes.length }])
  return { version: canvas.version, file }
}

async function reopen(page: Page, format: Format) {
  await page.reload()
  await expect(page.getByTestId('board-node')).toHaveCount(2)
  await expect(page.getByTestId('board-edge')).toHaveCount(1)
  await page.getByTestId('canvas-director-left').click()
  await expect(page.getByTestId('director-camera-cam_3')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('camera-aspect')).toHaveValue(format.aspect)
  await expect(page.getByTestId('director-capture')).toBeEnabled()
  await page.getByTestId('director-close').click()
}

async function roundTrip(page: Page, user: Owner, id: string, format: Format) {
  const original = await readShot(user, id, format)
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByTestId('archive-export-button').click(),
    expect(page.getByTestId('archive-export-status')).toHaveAttribute('data-state', 'success'),
  ])
  const buffer = await readFile(await file.path())
  const parsed = parseImportArchive(buffer, { fileName: file.suggestedFilename(), workbench: 'ic' })
  expect(parsed.report.ready).toBe(true)
  expect(parsed.projects).toHaveLength(1)
  expect(parsed.projects[0]?.archiveFiles).toMatchObject([original.file])
  await page.getByTestId('archive-file-input').setInputFiles({
    name: 'third-camera.zip',
    mimeType: 'application/zip',
    buffer,
  })
  await page.getByTestId('archive-import-button').click()
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  const copy = await page.getByTestId('canvas-detail').getAttribute('data-canvas-id')
  assert.ok(copy && copy !== id)
  await reopen(page, format)
  expect(await readShot(user, copy, format)).toEqual({ version: 1, file: original.file })
  expect(await readShot(user, id, format)).toEqual(original)
}

for (const format of formats) {
  test(`IC-005 第三机位 ${format.width}×${format.height} 写回、重开与归档回导`, async ({ page }, info) => {
    const services = await startWebServices({ readThroughPlatform: true })
    try {
      await blockExternal(page, services.webBase, services.blocked)
      const user = await owner(services.apiBase, 'thirdcamera')
      const scene = await seedScene(user)
      await loginBrowserAccount(page, services.webBase, user.email)
      await page.goto(services.webBase + '/ic-001/canvas')
      await page.getByTestId('canvas-item').filter({ hasText: scene.name }).click()
      await page.getByTestId('canvas-director-left').click()
      await expect(page.getByTestId('director-camera-list')).toHaveAttribute('data-count', '1')
      await page.getByTestId('director-add-camera').click()
      await page.getByTestId('director-add-camera').click()
      await page.getByTestId('camera-aspect').selectOption(format.aspect)
      await expect(page.getByTestId('director-camera-cam_3')).toHaveAttribute('aria-pressed', 'true')
      await page.getByTestId('director-capture').click()
      await expect(page.getByTestId('director-capture-status')).toContainText('已写回')
      await page.screenshot({ path: info.outputPath('third.png') })
      await page.getByTestId('director-close').click()
      await reopen(page, format)
      try {
        await roundTrip(page, user, scene.id, format)
      } catch (error) {
        await page.screenshot({ path: info.outputPath('roundtrip-failure.png') })
        throw error
      }
      await page.screenshot({ path: info.outputPath('reimported.png') })
      expect(services.blocked).toEqual([])
    } finally {
      await services.close()
    }
  })
}
