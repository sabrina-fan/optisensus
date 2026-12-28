import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { root } from './identity-fixtures.mts'
import { parseCanvas, asRecord } from '../../lib/canvas-archive-wire.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { owner, create, directorServices, type Owner } from './ic-005-services.mts'
import { observeActor } from './ic-dir-actor.mts'
import { openProject } from './ic-005-migration.mts'
import { fbx, materialPixels } from './ic-005-color-panels.mts'

test('IC-DIR-ASSET 主动保存个人模型，换设备插入独立项目副本', { timeout: 120000 }, async (t) => {
  const services = await directorServices(true)
  t.after(() => services.close())
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const user = await owner(services.apiBase, 'director-assets')
  const first = await create(user, '本机模型', false)
  const page = await openProject(browser, services.webBase, user, first.name)
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/personal-assets/entries')) writes.push(r.url())
  })
  await page.getByTestId('canvas-director-new').click()
  await expect(page.getByTestId('director-save-model')).toHaveCount(0)
  await page
    .getByTestId('director-local-file')
    .setInputFiles({ name: 'panels.fbx', mimeType: 'application/octet-stream', buffer: fbx })
  await expect(page.getByTestId('director-load-status')).toHaveAttribute('data-state', 'ok')
  assert.equal(writes.length, 0)
  await page.getByTestId('director-save-model').click({ timeout: 4000 })
  await expect(page.getByTestId('director-library-item')).toHaveCount(1)
  assert.equal(writes.length, 1)
  await expect(page.getByTestId('director-save-model')).toBeDisabled()
  await expect(page.getByTestId('director-library-item').locator('img')).toHaveJSProperty('complete', true)
  await page.getByTestId('director-stage').screenshot({ path: resolve(root, '.cache/dir-asset/library.png') })
  await page.context().close()
  const versions = new Set<unknown>()
  for (const title of ['工程一', '工程二']) {
    const copy = await create(user, title, false)
    const next = await openProject(browser, services.webBase, user, title)
    await next.getByTestId('canvas-director-new').click()
    // Isolate the project copy from the separately licensed built-in mannequin.
    await next.getByRole('button', { name: '删除所选', exact: true }).click()
    await expect(next.getByTestId('director-stage')).toHaveAttribute('data-objects', '0')
    // Removing the actor has its own autosave. Separate that revision from the import.
    await expect(next.getByTestId('director-save-status')).toContainText('已保存')
    const before = await fetch(user.base + '/' + copy.id, { headers: user.headers })
    const empty = parseCanvas(asRecord(await before.json())?.canvas)
    assert.ok(empty)
    assert.equal(empty.version, copy.version + 1)
    assert.equal(empty.document.media.length, 0)
    await next.getByTestId('director-open-library').click()
    await next.getByRole('button', { name: '添加到工程' }).click()
    await expect(next.getByTestId('director-library-status')).toContainText('已添加项目副本')
    await expect(next.getByTestId('director-asset-asset_local_1')).toContainText('已加载')
    await expect(next.getByTestId('director-asset-asset_local_1')).toHaveAttribute('data-status', 'ready')
    const result = await fetch(user.base + '/' + copy.id, { headers: user.headers })
    const saved = parseCanvas(asRecord(await result.json())?.canvas)
    assert.ok(saved)
    assert.equal(saved.version, empty.version + 1)
    assert.equal(saved.document.media.length, 1)
    assert.equal(saved.document.nodes[1]?.type, 'model')
    versions.add(asRecord(saved.document.nodes[1]?.metadata.assetReference)?.versionId)
    if (title === '工程二') await deleteSource(next)
    await next.context().close()
  }
  assert.equal(versions.size, 2)
  await verifyReopen(browser, services.webBase, user)
})
async function deleteSource(page: Page) {
  await page.getByLabel('模型名称', { exact: true }).fill('彩色板')
  await page.getByTestId('director-library-item').getByRole('button', { name: '重命名', exact: true }).click()
  await expect(page.getByTestId('director-library-item')).toContainText('彩色板')
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: '删除模型' }).click()
  await expect(page.getByTestId('director-library-item')).toHaveCount(0)
}
async function verifyReopen(browser: Browser, base: string, user: Owner) {
  for (const name of ['工程一', '工程二']) {
    const page = await openProject(browser, base, user, name)
    await page.getByTestId('canvas-director-director-1').click()
    await expect(page.getByTestId('director-asset-asset_local_1')).toHaveAttribute('data-status', 'ready')
    await expect(page.getByTestId('director-capture')).toBeEnabled()
    await page
      .getByTestId('director-stage')
      .screenshot({ path: resolve(root, '.cache/dir-asset/' + name + '.png') })
    if (name === '工程一') {
      await page.getByRole('button', { name: 'panels.fbx', exact: true }).click()
      await page.getByRole('button', { name: '删除所选' }).click()
      await expect(page.getByTestId('director-save-status')).toContainText('已保存')
      await page.getByTestId('director-close').click()
      await expect(page.getByTestId('canvas-node-count')).toHaveText('1')
    }
    await page.context().close()
  }
}

import {
  createSessionAccount,
  inviteMember,
  acceptInvitation,
  updateMemberRole,
} from './permissions-web-api.mts'
async function verifyPrivate(api: string, user: Owner, body: string) {
  const base = user.base.replace(/canvases$/u, 'personal-assets')
  for (const name of ['broken-synth.obj', 'textured-synth.obj', 'character-synth.fbx', 'broken.fbx']) {
    const data =
      name === 'broken.fbx'
        ? Buffer.from('FBXVersion: 7400')
        : await readFile(resolve(root, 'apps/web/public/ic-005/fixtures', name))
    const invalid = {
      ...asRecord(JSON.parse(body)),
      contentBase64: data.toString('base64'),
      metadata: { files: [[name, data.length]], digest: createHash('sha256').update(data).digest('hex') },
    }
    const result = await fetch(base + '/entries', {
      method: 'POST',
      headers: user.headers,
      body: JSON.stringify(invalid),
    })
    assert.equal(result.status, 400, name)
  }
  const replay = await fetch(base + '/entries', { method: 'POST', headers: user.headers, body })
  assert.equal(replay.status, 201)
  const own = await fetch(base, { headers: user.headers })
  const entries = asRecord(await own.json())?.entries
  assert.ok(Array.isArray(entries))
  assert.equal(entries.length, 1)
  const id = asRecord(entries[0])?.id
  assert.equal(typeof id, 'string')
  const guest = await createSessionAccount(api, 'assetguest@example.test', 'assetguest')
  await acceptInvitation(
    api,
    guest.cookie,
    await inviteMember(api, user.headers.Cookie, user.workspace, guest.email, 'member'),
  )
  const headers = { ...user.headers, Cookie: guest.cookie }
  const response = await fetch(base, { headers })
  assert.equal(response.status, 200)
  assert.deepEqual(asRecord(await response.json())?.entries, [])
  const other = await fetch(base + '/entries/' + String(id) + '/model', { headers })
  assert.equal(other.status, 404)
  const save = () => fetch(base + '/entries', { method: 'POST', headers, body })
  const saves = await Promise.all([save(), save()])
  assert.deepEqual(
    saves.map((r) => r.status),
    [201, 201],
  )
  const [first, second] = await Promise.all(
    saves.map(async (r) => asRecord(asRecord(await r.json())?.entry)?.id),
  )
  assert.equal(typeof first, 'string')
  assert.equal(first, second)
  assert.notEqual(first, id)
  await updateMemberRole(api, user.headers.Cookie, user.workspace, guest.userId, 'viewer')
  const revoked = await fetch(base + '/entries/' + String(first) + '/model', { headers })
  assert.equal(revoked.status, 403)
  const denied = await fetch(base + '/entries', { headers, body, method: 'POST' })
  assert.equal(denied.status, 403)
}
for (const format of ['obj', 'fbx'])
  test(
    'IC-DIR-ASSET ' + format + ' 缺件阻断、断网恢复、重复保存、贴图回读及授权隔离',
    { timeout: 100000 },
    async (t) => {
      const services = await directorServices(true)
      t.after(() => services.close())
      const browser = await chromium.launch({
        args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
      })
      t.after(() => browser.close())
      const user = await owner(services.apiBase, 'texture')
      await create(user, '配套文件', false)
      const page = await openProject(browser, services.webBase, user, '配套文件')
      await page.getByTestId('canvas-director-new').click()
      const names =
        format === 'fbx'
          ? ['character-synth.fbx', 'synth-checker.png']
          : ['textured-synth.obj', 'textured-synth.mtl', 'synth-checker.png']
      const files = names.map((n) => resolve(root, 'apps/web/public/ic-005/fixtures', n))
      const input = page.getByTestId('director-local-file')
      await input.setInputFiles(files.slice(0, -1))
      await expect(page.getByTestId('director-load-failure')).toContainText('缺少纹理')
      await expect(page.getByTestId('director-save-model')).toHaveCount(0)
      await input.setInputFiles(files)
      const save = page.getByTestId('director-save-model')
      await page.route('**/personal-assets/entries', (route) => route.abort(), { times: 1 })
      await save.click()
      await expect(page.getByTestId('director-library-status')).toContainText('重试')
      await expect(page.getByTestId('director-library-item')).toHaveCount(0)
      const request = page.waitForRequest('**/personal-assets/entries')
      await save.dblclick()
      await expect(page.getByTestId('director-library-item')).toHaveCount(1)
      await expect(page.getByTestId('director-library-item').locator('img')).toHaveJSProperty(
        'naturalWidth',
        72,
      )
      await verifyPrivate(services.apiBase, user, (await request).postData()!)
      await page.context().close()
      await create(user, '贴图复用', false)
      const copy = await openProject(browser, services.webBase, user, '贴图复用')
      const verifyLoad = observeActor(copy)
      await copy.getByTestId('canvas-director-new').click()
      await copy.getByTestId('director-open-library').click()
      await copy.route(
        '**/media/preview?*',
        (route) => route.fulfill({ status: 200, contentType: 'model/vnd.optisensus.bundle', body: 'bad' }),
        { times: 1 },
      )
      await copy.getByRole('button', { name: '添加到工程' }).click()
      await copy.getByRole('button', { name: '重试加载模型' }).click({ timeout: 7000 })
      await expect(copy.getByTestId('director-asset-asset_local_1')).toHaveAttribute('data-status', 'ready')
      const colors = await materialPixels(copy, 'director-stage-canvas')
      assert.ok(colors.red > 300 && colors.green > 300, JSON.stringify(colors))
      await copy
        .getByTestId('director-stage')
        .screenshot({ path: resolve(root, '.cache/dir-asset/texture-' + format + '.png') })
      if (process.env.OPTISENSUS_DIRECTOR_UE_GLB) {
        await verifyLoad()
        await verifyMixedScene(copy, user, services.webBase, browser, format)
      }
    },
  )

async function verifyMixedScene(page: Page, user: Owner, base: string, browser: Browser, format: string) {
  await page.getByTestId('director-edit-object').selectOption('char_1')
  await page.getByTestId('director-joint-angle').fill('32')
  await page.getByTestId('director-capture').click()
  await expect(page.getByTestId('director-capture-status')).toContainText('已写回')
  await page.context().close()

  const next = await openProject(browser, base, user, '贴图复用')
  const image = 'graph-image-director-shot-1'
  await expect(next.getByTestId(image)).toBeVisible()
  const colors = await materialPixels(next, image)
  assert.ok(colors.red > 300 && colors.green > 300)
  const verifyLoad = observeActor(next)
  await next.getByTestId('canvas-director-director-1').click()
  await expect(next.getByTestId('director-capture')).toBeEnabled()
  await next.getByTestId('director-edit-object').selectOption('char_1')
  await expect(next.getByTestId('director-joint-angle')).toHaveValue('32')
  await expect(next.getByTestId('director-stage')).toHaveAttribute('data-objects', '2')
  await expect(next.getByTestId('director-asset-asset_local_1')).toHaveAttribute('data-status', 'ready')
  await next
    .getByTestId('director-stage-canvas')
    .screenshot({ path: resolve(root, '.cache/dir-asset/mixed-' + format + '.png') })
  await verifyLoad()
}
