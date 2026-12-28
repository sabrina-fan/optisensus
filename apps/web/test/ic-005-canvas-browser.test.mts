import './support/ic-005-save.mts'
import { returnToOverviewAfterLogin, submitLoginForm } from './support/permissions-web-browser.mts'
import { fbx, materialPixels } from './support/ic-005-color-panels.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'
import type { CanvasProject } from '../lib/canvas-archive-types.ts'
import { root } from './support/identity-fixtures.mts'
import { directorServices, owner, create, type Owner } from './support/ic-005-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  acceptInvitation,
  inviteMember,
  updateMemberRole,
  createSessionAccount,
} from './support/permissions-web-api.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'

const evidence = resolve(root, '.cache/ic-005')
async function read(user: Owner, id: string) {
  const res = await fetch(user.base + '/' + id, { headers: user.headers })
  assert.equal(res.status, 200)
  const canvas = parseCanvas(asRecord(await res.json())?.canvas)
  assert.ok(canvas)
  return canvas
}

async function shoot(page: Page) {
  await page.getByTestId('director-capture').click()
  await expect(page.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'ok')
  await page.getByTestId('director-close').click()
}

const panels = { name: 'panels.fbx', mimeType: 'application/octet-stream', buffer: fbx }

async function addModels(page: Page) {
  await page.getByTestId('director-local-file').setInputFiles(panels)
  await expect(page.getByTestId('director-load-status')).toHaveAttribute('data-state', 'ok')
  const edit = page.getByTestId('director-edit-object')
  await edit.selectOption('model_1')
  await page.getByTestId('director-position-x').fill('1.1')
  await page.getByTestId('director-rotation-y').fill('20')
  await page.getByTestId('director-add-character').click()
  await edit.selectOption('char_2')
  await page.getByTestId('director-position-x').fill('-1.35')
  await page.getByTestId('director-body').selectOption('broad')
  await page.getByTestId('director-pose').selectOption('walk')
  await expect(page.getByTestId('director-capture')).toBeEnabled()
  const pixels = await materialPixels(page, 'director-stage-canvas')
  assert.ok(pixels.red > 300 && pixels.green > 300, JSON.stringify(pixels))
  return pixels
}

async function restoreModels(page: Page) {
  const edit = page.getByTestId('director-edit-object')
  await edit.selectOption('char_2')
  await expect(page.getByTestId('director-body')).toHaveValue('broad')
  await expect(page.getByTestId('director-pose')).toHaveValue('walk')
  await expect(page.getByTestId('director-position-x')).toHaveValue('-1.35')
  const capture = page.getByTestId('director-capture')
  await expect(capture).toBeDisabled()
  const file = page.getByTestId('director-local-file')
  await file.setInputFiles({ ...panels, buffer: Buffer.concat([fbx, Buffer.from('x')]) })
  await expect(page.getByTestId('director-load-status')).toContainText('摘要与保存版本不一致')
  await expect(capture).toBeDisabled()
  await page.getByTestId('director-stage').screenshot({ path: resolve(evidence, 'digest-mismatch.png') })
  await file.setInputFiles(panels)
  await expect(page.getByTestId('director-load-status')).toContainText('已重新导入')
  await expect(capture).toBeEnabled()
  await edit.selectOption('model_1')
  await expect(page.getByTestId('director-rotation-y')).toHaveValue('20')
  await expect(page.getByTestId('director-stage')).toHaveAttribute('data-objects', '3')
  return materialPixels(page, 'director-stage-canvas')
}

async function verifyCapture(page: Page, user: Owner, prior: CanvasProject) {
  await page.getByTestId('canvas-director-right').click()
  await page.getByTestId('director-add-camera').click()
  await page.getByTestId('camera-fov').fill('61')
  const stage = page.getByTestId('director-stage')
  const preview = await addModels(page)
  const revision = Number(await stage.getAttribute('data-revision'))
  const camera = await stage.getAttribute('data-active-camera')
  assert.notEqual(camera, 'cam_1')
  await stage.screenshot({ path: resolve(evidence, 'stage.png') })
  await shoot(page)
  const saved = await read(user, prior.id)
  assert.equal(saved.version, prior.version + 1)
  const { nodes, edges, media } = saved.document
  assert.deepEqual(saved.document.viewport, prior.document.viewport)
  assert.deepEqual(nodes[0], prior.document.nodes[0])
  assert.equal(nodes.length, 3)
  const shot = nodes[2]!.metadata
  assert.equal(shot.sourceNodeId, 'right')
  assert.equal(shot.sourceDirectorRevision, revision)
  assert.equal(shot.cameraId, camera)
  assert.equal(shot.storageKey, 'director:shot-2')
  assert.deepEqual(media[0], prior.document.media[0])
  assert.equal(shot.sourceStorageKey, 'director:shot-1')
  assert.deepEqual(shot.assetReference, prior.document.nodes[1]?.metadata.assetReference)
  assert.equal(edges[0]?.fromNodeId, 'right')
  assert.equal(edges[0]?.fromPortId, 'result')
  assert.equal(edges[0]?.toNodeId, nodes[2]!.id)
  const bytes = Buffer.from(String(shot.dataUrl).split(',')[1]!, 'base64')
  assert.equal(createHash('sha256').update(bytes).digest('hex'), shot.sha256)
  assert.equal(media.find((m) => m.storageKey === shot.storageKey)?.bytes, bytes.length)
  await expect(page.getByTestId('canvas-version')).toHaveAttribute('data-version', String(saved.version))
  const imageId = 'graph-image-' + nodes[2]!.id
  const original = await materialPixels(page, imageId)
  assert.ok(original.red > 300 && original.green > 300, JSON.stringify(original))
  assert.partialDeepStrictEqual(shot.sourceAssets, [
    { source: 'local', sha256: createHash('sha256').update(fbx).digest('hex') },
    { source: 'builtin' },
  ])
  await page.reload()
  await page.getByTestId('canvas-item').filter({ hasText: '双导演' }).click()
  const img = page.getByTestId('graph-image-' + nodes[2]!.id)
  await expect(img).toBeVisible()
  assert.deepEqual(await materialPixels(page, imageId), original)
  assert.equal(await img.getAttribute('src'), shot.dataUrl)
  assert.equal(await img.evaluate((el) => (el as HTMLImageElement).naturalWidth), shot.naturalWidth)
  await page.getByTestId('canvas-directors').screenshot({ path: resolve(evidence, 'reopened.png') })
  await page.getByTestId('canvas-director-right').click()
  await expect(stage).toHaveAttribute('data-active-camera', camera!)
  await expect(page.getByTestId('camera-fov')).toHaveValue('61')
  await expect(stage).toHaveAttribute('data-revision', String(revision))
  assert.deepEqual(await restoreModels(page), preview)
  assert.deepEqual(await read(user, prior.id), saved)
  return saved
}

test(
  'IC-005 项目画布 FBX 多色取景、人偶姿势、重开、版本冲突、授权与跨空间隔离',
  { timeout: 120000 },
  async (t) => {
    const services = await directorServices()
    t.after(() => services.close())
    const browser = await chromium.launch({
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    })
    t.after(() => browser.close())
    const user = await owner(services.apiBase, 'director')
    const other = await owner(services.apiBase, 'other')
    const empty = await create(user, '空画布', false)
    const prior = await create(user, '双导演', true)
    await verifyModelBoundary(services.webBase, user, other, prior.id)
    const page = await browser.newPage({ viewport: { width: 1440, height: 1460 }, serviceWorkers: 'block' })
    page.setDefaultTimeout(8000)
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await page.goto(services.webBase + '/login')
    await page.getByTestId('login-email').fill(user.email)
    await page.getByTestId('login-password').fill(permissionPasswords.changed)
    await page.getByTestId('login-submit').click()
    await expect(page).toHaveURL(/\/workbench$/u)
    await page.goto(services.webBase + '/ic-001/canvas')
    await page.getByTestId('canvas-item').filter({ hasText: '双导演' }).click()
    await expect(page.getByTestId('canvas-detail-name')).toHaveText('双导演')
    await expect(page.getByTestId('canvas-director-right')).toBeVisible()
    const saved = await verifyCapture(page, user, prior)
    assert.deepEqual(await read(user, empty.id), empty)
    await stale(page, user, prior, saved, other)
    const sequence = await shots(page, user, empty)
    assert.deepEqual((await read(user, prior.id)).document, saved.document)
    assert.equal(await page.evaluate(() => localStorage.getItem('optisensus:ic-005:director-lab:v1')), null)
    await page.getByTestId('canvas-item').filter({ hasText: '双导演' }).click()
    await page.getByTestId('canvas-director-left').click()
    await expect(page.getByTestId('director-stage')).toHaveAttribute('data-objects', '1')
    await expect(page.getByTestId('director-last-capture')).toHaveCount(0)
    await page.context().clearCookies()
    const expired = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().endsWith('/document'),
    )
    await page.getByTestId('director-capture').click()
    assert.equal((await expired).status(), 401)
    await expect(page).toHaveURL(/\/login$/u)
    await revoke({ services, user, browser, blocked, saved })
    const afterDenials = await read(user, prior.id)
    assert.equal(afterDenials.version, saved.version + 1)
    assert.deepEqual(afterDenials.document, saved.document)
    assert.deepEqual(await read(user, empty.id), sequence)
    assert.deepEqual(blocked, [])
  },
)

async function stale(page: Page, user: Owner, prior: CanvasProject, saved: CanvasProject, other: Owner) {
  const url = user.base + '/' + prior.id
  const write = {
    method: 'PUT',
    body: JSON.stringify({ expectedVersion: saved.version, document: saved.document }),
  }
  for (const base of [user.base, other.base]) {
    for (const init of [{}, write]) {
      const response = await fetch(base + '/' + prior.id + (init === write ? '/document' : ''), {
        ...init,
        headers: other.headers,
      })
      assert.ok([403, 404].includes(response.status), String(response.status))
    }
  }
  assert.deepEqual(await read(user, prior.id), saved)
  assert.equal((await fetch(url + '/document', { ...write, headers: user.headers })).status, 200)
  const pending = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/document'))
  await page.getByTestId('director-capture').click()
  assert.equal((await pending).status(), 412)
  await expect(page.getByTestId('director-capture-status')).toContainText('版本已变化')
  await expect(page.getByTestId('director-capture')).toBeDisabled()
  await page.getByTestId('director-capture-panel').screenshot({ path: resolve(evidence, 'stale.png') })
  assert.deepEqual((await read(user, prior.id)).document, saved.document)
  await page.getByTestId('director-close').click()
  await expect(page.getByTestId('canvas-version')).toHaveAttribute('data-version', String(saved.version + 1))
  await expect(page.getByTestId('canvas-director-right')).toBeEnabled()
}
async function revoke({
  services,
  user,
  browser,
  blocked,
  saved,
}: {
  services: Awaited<ReturnType<typeof directorServices>>
  user: Owner
  browser: import('@playwright/test').Browser
  blocked: string[]
  saved: CanvasProject
}) {
  const account = await createSessionAccount(services.apiBase, 'invited@example.test', 'invited')
  const invitation = await inviteMember(
    services.apiBase,
    user.headers.Cookie,
    user.workspace,
    account.email,
    'member',
  )
  await acceptInvitation(services.apiBase, account.cookie, invitation)
  const guest = await browser.newPage({ viewport: { width: 1440, height: 1200 }, serviceWorkers: 'block' })
  guest.setDefaultTimeout(8000)
  await blockExternal(guest, services.webBase, blocked)
  await guest.goto(services.webBase + '/login')
  await submitLoginForm(guest, account.email, permissionPasswords.changed)
  await returnToOverviewAfterLogin(guest)
  await expect(guest).toHaveURL(/\/workbench$/u)
  await guest.goto(services.webBase + '/ic-001/canvas')
  const open = guest.getByTestId('canvas-director-left')
  await guest.getByTestId('canvas-item').filter({ hasText: '双导演' }).click()
  await open.click()
  await expect(guest.getByTestId('director-capture')).toBeEnabled()
  await updateMemberRole(services.apiBase, user.headers.Cookie, user.workspace, account.userId, 'viewer')
  const endpoint = services.webBase + actorPath(user, saved.id)
  assert.equal((await loadRig(endpoint, account.cookie)).status, 403)
  assert.equal((await loadRig(endpoint, user.headers.Cookie)).status, 200)
  const denied = guest.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/document'))
  await guest.getByTestId('director-capture').click()
  assert.equal((await denied).status(), 403)
  await expect(guest.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'error')
  await expect(guest.getByTestId('director-capture')).toBeDisabled()
  await expect(guest.getByTestId('director-capture-guard')).toContainText('无权写入')
  await guest.getByTestId('director-capture-panel').screenshot({ path: resolve(evidence, 'revoked.png') })
  await guest.getByTestId('director-close').click()
  await expect(open).toBeDisabled()
  await guest.reload()
  await guest.getByTestId('canvas-item').filter({ hasText: '双导演' }).click()
  await expect(open).toBeDisabled()
  await expect(guest.getByTestId('canvas-director-right')).toBeDisabled()
  await expect(guest.getByTestId('graph-image-' + saved.document.nodes[2]!.id)).toBeVisible()
  await guest.getByTestId('canvas-directors').screenshot({ path: resolve(evidence, 'viewer.png') })
}
async function shots(page: Page, user: Owner, empty: CanvasProject) {
  await page.getByTestId('canvas-item').filter({ hasText: '空画布' }).click()
  await page.getByTestId('canvas-director-new').click()
  for (const fov of ['45', '55', '65']) {
    await page.getByTestId('camera-fov').fill(fov)
    await page.getByTestId('director-capture').click()
    await expect(page.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'ok')
  }
  await page.getByTestId('director-close').click()
  await expect(page.getByTestId('canvas-node-count')).toHaveText('4')
  const sequence = await read(user, empty.id)
  assert.equal(sequence.version, empty.version + 3)
  assert.equal(sequence.document.edges.length, 3)
  assert.equal(sequence.document.nodes[0]?.metadata.assetReference, undefined)
  assert.equal(sequence.document.nodes[1]?.metadata.assetReference, undefined)
  assert.equal(new Set(sequence.document.nodes.slice(1).map((n) => n.metadata.sha256)).size, 3)

  await page.getByTestId('canvas-director-director-1').click()
  await page.getByTestId('director-add-camera').click()
  await page.getByTestId('director-add-camera').click()
  await page.getByLabel('选择机位 2').uncheck()
  const save = page.getByRole('button', { name: '保存工程与机位' })
  await expect(save).toBeVisible()
  await save.click()
  await expect(page.getByTestId('director-capture-status')).toContainText('已保存')
  const edited = await read(user, empty.id)
  assert.equal(edited.version, sequence.version + 1)
  assert.equal(edited.document.nodes.length, 4)
  await page.getByTestId('director-close').click()
  await expect(page.getByTestId('canvas-version')).toHaveAttribute('data-version', String(edited.version))
  await page.getByTestId('canvas-director-director-1').click()
  await expect(page.getByLabel('选择机位 2')).not.toBeChecked()
  await page.getByRole('button', { name: /批量截图/ }).click()
  await expect(page.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'ok')
  const batch = await read(user, empty.id)
  assert.equal(batch.version, edited.version + 1)
  assert.deepEqual(
    batch.document.nodes.slice(-2).map((n) => n.metadata.cameraId),
    ['cam_1', 'cam_3'],
  )
  assert.equal(batch.document.edges.length, 5)
  await page.getByTestId('director-close').click()
  await expect(page.getByTestId('canvas-node-count')).toHaveText('6')
  return batch
}

function actorPath(user: Owner, id: string) {
  return (
    '/api/ic/director/actor?' + new URLSearchParams({ workspaceId: user.workspace, canvasId: id }).toString()
  )
}
function loadRig(url: string, cookie = '') {
  return fetch(url, { method: 'POST', headers: { cookie, 'x-director-render': 'ue-v1' } })
}
async function verifyModelBoundary(base: string, user: Owner, other: Owner, id: string) {
  const url = base + actorPath(user, id)
  assert.equal((await fetch(url, { headers: user.headers })).status, 405)
  assert.equal((await loadRig(url)).status, 401)
  assert.equal((await loadRig(url, other.headers.Cookie)).status, 403)
  assert.equal((await loadRig(base + actorPath(other, id), other.headers.Cookie)).status, 403)
  const res = await loadRig(url, user.headers.Cookie)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('cache-control') ?? '', /no-store/)
  const data = new Uint8Array(await res.arrayBuffer())
  assert.equal(data.length, 750464)
  assert.equal(
    createHash('sha256').update(data).digest('hex'),
    '5622c6150467fb96ff70d30eb3393286131c8523feaa3b78f80515d499cb1a14',
  )
  for (const legacy of [
    'models/director-mannequin-original.glb',
    'fixtures/mannequin-synth.obj',
    'models/ue-mannequin-retopology.glb',
  ]) {
    assert.equal((await fetch(base + '/ic-005/' + legacy)).status, 404)
  }
}

test('IC-GLB 旧版工程保留原件直到确认保存，换设备不再迁移', { timeout: 100000 }, async (t) => {
  const services = await directorServices()
  t.after(() => services.close())
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const user = await owner(services.apiBase, 'migration')
  const prior = await create(user, '旧版场景', true)
  const { legacyCanvas, openProject } = await import('./support/ic-005-migration.mts')
  await legacyCanvas(user, prior)
  const before = await read(user, prior.id)
  const page = await openProject(browser, services.webBase, user, '旧版场景')
  const open = page.getByTestId('canvas-director-left')
  page.once('dialog', (dialog) => dialog.dismiss())
  await open.click()
  await expect(page.getByText(/已取消迁移/)).toBeVisible()
  assert.deepEqual(await read(user, prior.id), before)
  page.once('dialog', (dialog) => dialog.accept())
  await open.click()
  await expect(page.getByTestId('director-capture')).toBeEnabled()
  assert.deepEqual(await read(user, prior.id), before)
  await page.getByTestId('director-edit-object').selectOption('char_3')
  await expect(page.getByTestId('director-pose')).toHaveValue('sit')
  await page.getByTestId('director-joint').selectOption('leftElbow.bend')
  await page.getByTestId('director-joint-angle').fill('40')
  await shoot(page)
  const saved = await read(user, prior.id)
  assert.equal(saved.version, before.version + 1)
  assert.ok(!JSON.stringify(saved.document).includes('mannequin/v1/'))
  await page.context().close()
  const other = await openProject(browser, services.webBase, user, '旧版场景')
  await other.getByTestId('canvas-director-left').click()
  await expect(other.getByTestId('director-stage')).toHaveAttribute('data-objects', '3')
  await other.getByTestId('director-edit-object').selectOption('char_3')
  await expect(other.getByTestId('director-pose')).toHaveValue('sit')
  await other.getByTestId('director-joint').selectOption('leftElbow.bend')
  await expect(other.getByTestId('director-joint-angle')).toHaveValue('40')
  await expect(other.getByTestId('director-capture')).toBeEnabled()
  await other.getByTestId('director-stage').screenshot({ path: resolve(evidence, 'migrated.png') })
  assert.deepEqual(await read(user, prior.id), saved)
})

test('IC-GLB 两名员工独立项目并行使用原版第三机位，换设备保留各自角色', { timeout: 105000 }, async (t) => {
  const { simultaneousStages } = await import('./support/ic-005-pair.mts')
  const services = await directorServices()
  t.after(() => services.close())
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  await simultaneousStages(browser, services)
})

test('IC-DIR-VIEW 交互取景与绑定在保存重开后保持，快捷机位不影响其他机位', { timeout: 100000 }, async (t) => {
  const { verifyView } = await import('./support/ic-005-view.mts')
  const services = await directorServices()
  t.after(() => services.close())
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  await verifyView(browser, services)
})
