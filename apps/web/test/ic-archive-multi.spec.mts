import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { batchSuite, independent, projects } from './support/ic-canvas-batch.mts'
import { openWorkspace, doubleSubmit } from './support/ui-ic-canvas-archive-fixture.mts'
import { voiceArchive, checkZip } from './business-ic-canvas-package-media.mts'
import { asRecord, parseImportedCanvases } from '../lib/canvas-archive-wire.ts'
import { validPackage } from '../lib/ic/canvas/canvas-package-format.ts'

const fixture = batchSuite('multi', 1)
async function download(page: Page, name: string) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name, exact: true }).click()
  return readFile(await (await pending).path())
}
async function importZip(page: Page, buffer: Buffer) {
  await page
    .getByTestId('archive-file-input')
    .setInputFiles({ name: 'clip.zip', mimeType: 'application/zip', buffer })
  await expect(page.getByTestId('archive-import-button')).toBeEnabled()
  const response = page.waitForResponse('**/canvases/archive/import')
  await doubleSubmit(page.getByTestId('archive-import-button'))
  const posted = await response
  expect(posted.status()).toBe(201)
  const body = asRecord(await posted.json())
  if (!Array.isArray(body?.canvases)) throw Error('缺少导入回执')
  const parsed = parseImportedCanvases(body.canvases, posted.status())
  if (!parsed.ok) throw Error(parsed.error.code)
  return parsed.value
}
test('IC-ARCHIVE-MULTI 独立页及两处列表按勾选顺序导出，导回副本重开', async ({ page }, info) => {
  const state = fixture()
  await independent(page, state)
  const a = await voiceArchive(1),
    b = await voiceArchive(2)
  const [first] = await importZip(page, a.bytes)
  const [second] = await importZip(page, b.bytes)
  await expect(page.getByTestId('archive-import-button')).toBeEnabled()
  const ids = [first!.id, second!.id]
  let bytes: Buffer = Buffer.alloc(0)
  for (const entry of ['html', 'projects', 'archive']) {
    if (entry === 'projects') await projects(page, state)
    if (entry === 'archive') await openWorkspace(page, state, state.workspaceId, first!.id)
    for (const id of ids) await page.locator('input[data-batch-id="' + id + '"]').check({ timeout: 10000 })
    const manifest: unknown = JSON.parse((await download(page, '导出 JSON')).toString())
    if (!validPackage(manifest)) throw Error('清单无效')
    expect(manifest.projects.map((p) => p.project.id)).toEqual(ids)
    bytes = await download(page, '导出 ZIP')
    await checkZip(bytes, ids, [a.digests, b.digests])
    await page.screenshot({ path: info.outputPath(entry + '.png'), fullPage: true })
  }
  const imports: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/canvases/archive/import')) imports.push(request.method())
  })
  const copies = await importZip(page, bytes)
  expect(copies.map((item) => item.name)).toEqual([first!.name, second!.name])
  expect(imports).toEqual(['POST'])
  expect(new Set([...ids, ...copies.map((item) => item.id)]).size).toBe(4)
  for (const copy of copies) {
    await openWorkspace(page, state, state.workspaceId, copy.id)
    await page.reload()
    await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', copy.id)
    await expect(page.getByTestId('canvas-media-item')).toHaveCount(4)
    const expected = copy.id === copies[0]!.id ? a : b
    for (const digest of Object.values(expected.digests))
      await expect(
        page.locator('[data-testid="canvas-media-item"][data-sha256="' + digest + '"]'),
      ).toHaveCount(1)
  }
})

test('IC-ARCHIVE-MULTI 项目页导入失败保留文件，重试后仅新增一个副本', async ({ page }) => {
  const state = fixture()
  await projects(page, state)
  await page.getByText('导入 ZIP 归档', { exact: true }).click()
  const count = await page.locator('input[data-batch-id]').count()
  const file = await voiceArchive(3)
  await page.route(
    '**/canvases/archive/import',
    (route) => route.fulfill({ status: 503, json: { message: '稍后重试', code: 'TEMPORARY' } }),
    { times: 1 },
  )
  await page
    .getByTestId('archive-file-input')
    .setInputFiles({ name: 'retry.zip', mimeType: 'application/zip', buffer: file.bytes })
  const submit = page.getByTestId('archive-import-button')
  await expect(submit).toBeEnabled()
  await doubleSubmit(submit)
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'error')
  await expect(page.locator('input[data-batch-id]')).toHaveCount(count)
  await doubleSubmit(submit)
  await expect(page.locator('input[data-batch-id]')).toHaveCount(count + 1)
  await page.reload()
  await expect(page.locator('input[data-batch-id]')).toHaveCount(count + 1)
})

for (const fault of ['撤权', '换号', '版本变化'] as const) {
  test('IC-ARCHIVE-MULTI 项目页取件后' + fault + '阻止 ZIP 下载', async ({ page }) => {
    const state = fixture()
    await projects(page, state)
    const id = state.canvases[0]!.id
    await page.locator('input[data-batch-id="' + id + '"]').check()
    const downloads: string[] = []
    page.on('download', (file) => downloads.push(file.suggestedFilename()))
    let collected = false
    let intercepted = false
    await page.route('**/canvases/' + id + '/archive', async (route) => {
      const response = await route.fetch()
      collected = response.ok()
      await route.fulfill({ response })
    })
    const endpoint = {
      撤权: '**/workbenches/ic/projects',
      换号: '**/api/auth/get-session',
      版本变化: '**/canvases',
    }[fault]
    await page.route(endpoint, async (route) => {
      if (!collected) return route.fallback()
      intercepted = true
      if (fault === '撤权') return route.fulfill({ status: 403, json: {} })
      if (fault === '换号') return route.fulfill({ json: { user: { id: 'other-user' } } })
      const response = await route.fetch()
      const json = (await response.json()) as { canvases: { id: string; version: number }[] }
      const canvas = json.canvases.find((item) => item.id === id)!
      canvas.version += 1
      return route.fulfill({ response, json })
    })
    await page.getByRole('button', { name: '导出 ZIP' }).click()
    const message = {
      撤权: '工作台权限已撤销，或当前账号无权访问。',
      换号: '账号或画布权限已变更',
      版本变化: '画布版本已变化',
    }[fault]
    await expect(page.getByText(message, { exact: false })).toBeVisible()
    expect(intercepted).toBe(true)
    expect(downloads).toEqual([])
  })
}
