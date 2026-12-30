import { build } from 'vite'
import { join } from 'node:path'
import { root, webDir } from './support/identity-fixtures.mts'
import { randomUUID } from 'node:crypto'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import {
  services,
  scope,
  seed,
  checkCanvasTargets,
  publish,
  rejectGeneration,
  type Accounts,
  type WebServices,
  type Bench,
  type Copy,
} from './support/asset-picker-flow.mts'
import { waitReadyPreview } from './support/cy-001-editor-flow.mts'
import { generateProxyBytes, configureFixtures } from './support/editor-web-infra.mts'
import { expect, test, type Page } from '@playwright/test'

import { blockExternal } from './support/identity-web-support.mts'
import { prepareWebPermissions } from './support/permissions-web-setup.mts'
import { openIcCanvasTool } from './support/panel-navigation.mts'
import { login } from './support/qa-ica-browser.mts'

const shots = '../../.cache/pick/'
async function enter(page: Page, s: WebServices, data: Accounts, bench: Bench) {
  const workspaceId = data.workspaces[bench]
  const projectId = data.projects[bench].id

  if (bench === 'ic') {
    const canvas = await openIcCanvasTool(page, s.webBase, workspaceId, '我的素材')
    expect(canvas).not.toEqual(projectId)
    await expect(page.getByRole('button', { name: '从素材库选用' })).toBeDisabled()
    await page.getByLabel('素材目标项目').selectOption(projectId)
  } else {
    const path = bench === 'jm' ? 'narration' : 'editor'
    await page.goto(
      `${s.webBase}/workbench/${bench}/projects/${projectId}/${path}?workspaceId=${workspaceId}`,
    )
    if (bench === 'jm') await page.locator('button[aria-controls="jm-references"]').first().click()
  }
  const button = page.getByRole('button', { name: '从素材库选用' })
  await expect(button).toBeVisible()
  await button.click()
  const dialog = page.getByRole('dialog', { name: '从素材库选用' })
  await expect(dialog.getByRole('searchbox')).toBeEnabled()
  await page.screenshot({ path: shots + 'open-' + bench + '.png' })
  return dialog
}
test('SH-LIB-PICK 三个单台账号在各自项目独立选用', async ({ browser }) => {
  const s = await services()
  try {
    const data = await prepareWebPermissions(s.apiBase)
    const source = await publish(s, data)
    await buildPage()
    for (const bench of ['cy', 'ic', 'jm'] as const) {
      const page = await browser.newPage({ serviceWorkers: 'block' })
      try {
        await bothPages(page, s, data, bench, source)
      } finally {
        await page.close()
      }
    }
    const original = await permissionApiRequest(
      s.apiBase,
      scope(data.workspaces.multi, 'cy') + '/projects/' + data.projects.multiCy.id + '/assets',
      { cookie: source.cookie },
    )
    expect(original.body.assets).toHaveLength(1)
    expect(original.text).toContain(source.asset.versionId)
    expect(s.modelSimulator.operations).toHaveLength(0)
    expect(s.blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('JM 项目私库选用回执不能替代人物和生成授权', async () => {
  const s = await services()
  try {
    const data = await prepareWebPermissions(s.apiBase)
    const { cookie, entry, asset } = await seed(s, data)
    const base = scope(data.workspaces.multi, 'jm')
    const projectId = data.projects.multiJm.id
    const path = base + '/asset-catalog/' + entry.id + '/select'
    const body = { purpose: 'reference', projectId, requestId: randomUUID() }
    const select = () => permissionApiRequest(s.apiBase, path, { cookie, method: 'POST', body })
    const result = await select()
    expect(result.status, result.text).toBe(201)
    expect((await select()).body).toEqual(result.body)
    const copy = result.body as Copy
    expect(copy.version).not.toBe(entry.version)
    await checkCanvasTargets(s, data, entry.id)
    await rejectGeneration(s, cookie, base + '/projects/' + projectId, copy, asset.sha256)
    expect(s.blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function play(page: Page) {
  const video = page.locator('video.os-picker-media').first()
  await expect(video).toBeVisible()
  await video.evaluate(async (node: HTMLVideoElement) => {
    node.muted = true
    await node.play()
  })
  await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.currentTime)).toBeGreaterThan(0)
}
async function saveCanvas(page: Page, copy: Copy, projectId: string) {
  await play(page)
  const request = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/document'))
  await page.getByTestId('board-save').click()
  const response = await request
  expect(response.ok(), await response.text()).toBe(true)
  const body = response.request().postDataJSON() as {
    document: { nodes: { metadata: Record<string, unknown> }[] }
  }
  expect(body.document.nodes).toHaveLength(1)
  expect(body.document.nodes[0]?.metadata.projectAsset).toMatchObject({
    projectId,
    assetId: copy.assetId,
    version: copy.version,
  })
  expect(JSON.stringify(body)).not.toMatch(/https?:|blob:|storageKey|assetReference|read-grants/u)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('board-node')).toHaveCount(1)
  await play(page)
}
async function saveCut(page: Page, copy: Copy) {
  await expect(page.getByTestId('editor-source-select')).toHaveValue(copy.assetId)
  await page.getByTestId('editor-init-width').fill('160')
  await page.getByTestId('editor-init-height').fill('288')
  const init = page.waitForResponse((r) => r.url().endsWith('/editor/init'))
  await page.getByTestId('editor-init-submit').click()
  const response = await init
  expect(response.ok(), await response.text()).toBe(true)
  const source = { assetId: copy.assetId, versionId: copy.version }
  expect(response.request().postDataJSON()).toMatchObject({ source })
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  const loaded = page.waitForResponse((r) => r.url().endsWith('/editor') && r.request().method() === 'GET')
  await page.reload()
  const body = await (await loaded).text()
  expect(body).toContain(copy.version)
  expect(body).toContain(copy.assetId)
  await waitReadyPreview(page)
  await expect(page.getByRole('button', { name: '从素材库选用' })).toBeEnabled()
}
async function reopenReference(page: Page, copy: Copy) {
  const selector = page.getByLabel('查看项目参考')
  await expect(selector).toHaveValue(copy.assetId)
  await play(page)
  await page.reload()
  await page.locator('button[aria-controls="jm-references"]').first().click()
  await selector.selectOption(copy.assetId)
  await expect(selector.locator('option:checked')).toContainText(copy.version)
  await play(page)
}
async function useVersion(page: Page, version: string, id: string, label: string, projectId: string) {
  const dialog = page.getByRole('dialog', { name: '从素材库选用' })
  await dialog.getByText('公共库').click()
  await dialog.getByRole('searchbox').fill('彩色')
  await dialog.getByRole('button', { name: /彩色测试片/ }).click()
  await expect(dialog.getByText('版本 ' + version)).toBeVisible()
  const grant = page.waitForResponse((r) => r.url().endsWith('/asset-catalog/' + id + '/read-grants'))
  await dialog.getByRole('button', { name: '预览', exact: true }).click()
  expect((await grant).status()).toBe(201)
  await expect
    .poll(() => dialog.locator('video').evaluate((node: HTMLVideoElement) => node.videoWidth))
    .toBe(160)
  await page.screenshot({ path: shots + label + '-pick.png' })
  const selected = page.waitForResponse((r) => r.url().endsWith('/' + id + '/select'))
  await dialog.getByText('选用此版本').click()
  const response = await selected
  expect(response.status(), await response.text()).toBe(201)
  expect(response.request().postDataJSON()).toMatchObject({ projectId, purpose: 'reference' })
  const copy = (await response.json()) as Copy
  expect(copy.version).not.toBe(version)
  await expect(dialog).toHaveCount(0)
  return copy
}

const outDir = join(root, '.cache/pick/live')
async function buildPage() {
  await build({
    configFile: false,
    logLevel: 'error',
    root: join(webDir, 'test/support'),
    build: { outDir, rolldownOptions: { input: join(webDir, 'test/support/asset-picker.html') } },
  })
}
type Source = Awaited<ReturnType<typeof publish>>
async function bothPages(page: Page, s: WebServices, data: Accounts, bench: Bench, source: Source) {
  const projectId = data.projects[bench].id
  const workspaceId = data.workspaces[bench]
  const cookie = data.accounts[bench].cookie
  await enterHtml(page, s, bench, data)
  const pick = (label: string) =>
    useVersion(page, source.entry.version, source.id, label + '-' + bench, projectId)
  const first = await pick('HTML')
  await expect(page.locator('main output')).toContainText(first.version)
  const dialog = await enter(page, s, data, bench)
  await expect(dialog.getByText('暂无素材')).toBeVisible()
  const copy = await pick('React')
  expect(copy.assetId).not.toBe(first.assetId)
  const project = scope(workspaceId, bench) + '/projects/' + projectId
  const assets = await permissionApiRequest(s.apiBase, project + '/assets', { cookie })
  expect(assets.body.assets).toHaveLength(2)
  for (const item of [first, copy]) {
    expect(assets.body.assets).toContainEqual(
      expect.objectContaining({
        id: item.assetId,
        projectId,
        purpose: 'reference',
        currentVersion: expect.objectContaining({ versionId: item.version, sha256: source.asset.sha256 }),
      }),
    )
  }
  if (bench === 'ic') await saveCanvas(page, copy, projectId)
  if (bench === 'cy') {
    const media = { width: 160, height: 288, fps: 30 }
    configureFixtures(s.simulator, copy.version, await generateProxyBytes(media), media)
    await saveCut(page, copy)
    await page.screenshot({ path: shots + 'source-cy.png' })
    await page.getByRole('button', { name: '从素材库选用' }).click()
    const replacement = await pick('replacement')
    await expect(page.getByTestId('editor-replacement-asset')).toHaveValue(replacement.assetId)
    await page.getByTestId('editor-save').click()
    await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1')
    const revised = await permissionApiRequest(s.apiBase, project + '/editor/revisions/1', { cookie })
    expect(revised.status).toBe(200)
    expect(revised.text).toContain(replacement.version)
    await page.reload()
    await expect(page.getByTestId('editor-replacement-asset')).toHaveValue(replacement.assetId)
  }
  if (bench === 'jm') {
    await reopenReference(page, copy)
    await page.screenshot({ path: shots + 'jm-reference.png' })
    await withdrawn(page, s, source)
    await page.getByLabel('查看项目参考').selectOption(copy.assetId)
    await play(page)
    const remaining = await permissionApiRequest(s.apiBase, project + '/assets', { cookie })
    expect(remaining.body.assets).toEqual(assets.body.assets)
    await rejectGeneration(s, cookie, project, copy, source.asset.sha256)
  }
  await page.screenshot({ path: shots + 'reopened-' + bench + '.png' })
  if (bench === 'ic') {
    await login(page, s.webBase, data.accounts.cy.cookie)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.locator('video.os-picker-media')).toHaveCount(0)
  }
}

async function withdrawn(page: Page, s: WebServices, source: Source) {
  await page.getByRole('button', { name: '从素材库选用' }).click()
  const dialog = page.getByRole('dialog', { name: '从素材库选用' })
  await dialog.getByText('公共库').click()
  await dialog.getByRole('button', { name: /彩色测试片/ }).click()
  await expect(dialog.getByText('选用此版本')).toBeEnabled()
  const gone = await permissionApiRequest(s.apiBase, source.catalog + '/' + source.id + '/withdraw', {
    method: 'POST',
    cookie: source.cookie,
    body: { requestId: randomUUID() },
  })
  expect(gone.status, gone.text).toBe(200)
  const missing = page.waitForResponse((r) => r.url().endsWith('/' + source.id + '/read-grants'))
  await dialog.getByText('预览', { exact: true }).click()
  expect((await missing).status()).toBe(404)
  await expect(dialog.locator('video')).toHaveCount(0)
  const denied = page.waitForResponse((r) => r.url().endsWith('/asset-catalog/' + source.id))
  await dialog.getByText('选用此版本').click()
  expect((await denied).status()).toBe(404)
  await dialog.getByText('刷新').click()
  await expect(dialog.getByText('暂无素材')).toBeVisible()
  await dialog.getByText('关闭').click()
  await page.reload()
  await page.locator('button[aria-controls="jm-references"]').first().click()
}

async function enterHtml(page: Page, s: WebServices, bench: Bench, data: Accounts) {
  const workspaceId = data.workspaces[bench]
  const projectId = data.projects[bench].id
  const cookie = data.accounts[bench].cookie
  await blockExternal(page, s.webBase, s.blocked, [s.platformUrl, s.assets.url])
  await page.context().grantPermissions(['local-network-access'], { origin: s.webBase })
  await login(page, s.webBase, cookie)
  page.setDefaultTimeout(12000)
  await page.route(s.webBase + '/assets/*', (r) =>
    r.fulfill({ path: join(outDir, new URL(r.request().url()).pathname) }),
  )
  await page.route(s.webBase + '/asset-picker.html?*', (r) =>
    r.fulfill({ path: join(outDir, 'asset-picker.html') }),
  )
  await page.goto(
    s.webBase + '/asset-picker.html?' + new URLSearchParams({ workspaceId, workbench: bench, projectId }),
  )
  await page.getByRole('button', { name: '从素材库选用' }).click()
}
