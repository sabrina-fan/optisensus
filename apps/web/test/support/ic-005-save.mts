import { defaultProject } from '../../app/ic-005/director-lab/project.ts'
import { addPrimitive } from '../../app/ic-005/director-lab/primitives.ts'
import { resolve } from 'node:path'
import { root } from './identity-fixtures.mts'
import { asRecord, parseCanvas } from '../../lib/canvas-archive-wire.ts'
import { blockExternal } from './identity-web-support.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import { test } from 'node:test'
import {
  removeMember,
  acceptInvitation,
  inviteMember,
  updateMemberRole,
  createSessionAccount,
} from './permissions-web-api.mts'
import assert from 'node:assert/strict'
import { chromium, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { openProject } from './ic-005-migration.mts'
import { create, owner, directorServices, type Owner } from './ic-005-services.mts'

// 保存回归只需要可取景的合成场景，不依赖授权人偶文件。
async function scene(user: Owner, name: string) {
  const canvas = await create(user, name, true)
  const project = addPrimitive({ ...defaultProject(), assets: [], objects: [] }, 'box', 'box_1')
  canvas.document.nodes[1]!.metadata.directorProject = project
  const response = await fetch(user.base + '/' + canvas.id + '/document', {
    method: 'PUT',
    headers: user.headers,
    body: JSON.stringify({ expectedVersion: canvas.version, document: canvas.document }),
  })
  assert.equal(response.status, 200)
  return read(user, canvas.id)
}

async function verifySave(browser: Browser, services: Awaited<ReturnType<typeof directorServices>>) {
  const user = await owner(services.apiBase, 'autosave')
  const prior = await scene(user, '自动暂存')
  const page = await openProject(browser, services.webBase, user, prior.name)
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'PUT') writes.push(r.url())
  })
  await page.getByTestId('canvas-director-right').click()
  const add = page.getByTestId('director-add-camera')
  await add.click()
  await add.click()
  await expect(page.getByTestId('director-save-status')).toContainText('已保存')
  assert.equal(writes.length, 1)
  await recover(page, prior.name)
  assert.equal(writes.length, 2)
  await sameEdit(page)
  assert.equal(writes.length, 3)
  await overlap(page)
  assert.equal(writes.length, 5)
  await lostReply(page)
  assert.equal(writes.length, 6)
  const before = await read(user, prior.id)
  assert.equal(before.version, prior.version + 6)
  assert.equal(before.document.nodes.length, 2)
  assert.deepEqual(before.document.nodes[0], prior.document.nodes[0])
  assert.deepEqual(before.document.edges, prior.document.edges)
  await conflict(browser, services.webBase, user, page, prior.name)
  const after = await read(user, prior.id)
  assert.equal(after.version, before.version + 1)
  assert.equal(writes.length, 7)
}

const evidence = resolve(root, '.cache/dir-save')
async function read(user: Owner, id: string) {
  const result = await fetch(user.base + '/' + id, { headers: user.headers })
  assert.equal(result.status, 200)
  const canvas = parseCanvas(asRecord(await result.json())?.canvas)
  assert.ok(canvas)
  return canvas
}

async function recover(page: Page, name: string) {
  const status = page.getByTestId('director-save-status')
  const fov = page.getByTestId('camera-fov')
  await page.context().setOffline(true)
  await fov.fill('62')
  await expect(status).toContainText('已本地暂存')
  await page.getByTestId('director-stage').screenshot({ path: resolve(evidence, 'offline.png') })
  page.once('dialog', (dialog) => void dialog.dismiss())
  await page.keyboard.press('Escape')
  await expect(fov).toHaveValue('62')
  await page.goto('about:blank')
  await page.context().setOffline(false)
  await page.goBack()
  await page.getByTestId('canvas-item').filter({ hasText: name }).click()
  await page.getByTestId('canvas-director-left').click()
  await expect(fov).toHaveValue('45')
  await page.getByTestId('director-close').click()
  await page.getByTestId('canvas-director-right').click()
  await expect(fov).toHaveValue('62')
  await expect(status).toContainText('已保存')
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function sameEdit(page: Page) {
  const status = page.getByTestId('director-save-status')
  await page.context().setOffline(true)
  await page.getByTestId('camera-fov').fill('64')
  await expect(status).toContainText('已本地暂存')
  const gate = deferred()
  await page.route(
    '**/document',
    async (route) => {
      const response = await route.fetch()
      await gate.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const started = page.waitForRequest((r) => r.method() === 'PUT')
  await page.context().setOffline(false)
  await started
  await page.getByRole('button', { name: '保存工程与机位' }).click()
  await expect(status).toContainText('保存中')
  gate.resolve()
  await expect(status).toContainText('已保存')
  await expect(page.getByTestId('director-capture-status')).toContainText('已保存')
}

async function overlap(page: Page) {
  const gate = deferred()
  const arrived = deferred()
  await page.route(
    '**/document',
    async (route) => {
      const response = await route.fetch()
      arrived.resolve()
      await gate.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const fov = page.getByTestId('camera-fov')
  await fov.fill('66')
  await arrived.promise
  await fov.fill('67')
  await page.getByRole('button', { name: '保存工程与机位' }).click()
  await expect(page.getByTestId('director-save-status')).toContainText('保存中')
  gate.resolve()
  await expect(page.getByTestId('director-capture-status')).toContainText('已保存')
  await expect(fov).toHaveValue('67')
  await expect(page.getByTestId('director-save-status')).toContainText('已保存')
}

async function lostReply(page: Page) {
  await page.route(
    '**/document',
    async (route) => {
      const result = await route.fetch()
      assert.equal(result.status(), 200)
      await route.abort()
    },
    { times: 1 },
  )
  await page.getByTestId('camera-fov').fill('69')
  const status = page.getByTestId('director-save-status')
  await expect(status).toContainText('保存失败')
  await page.getByRole('button', { name: '重试保存' }).click()
  await expect(status).toContainText('已保存')
  await page.getByTestId('director-stage').screenshot({ path: resolve(evidence, 'saved.png') })
}

async function conflict(browser: Browser, base: string, user: Owner, page: Page, name: string) {
  const other = await openProject(browser, base, user, name)
  await other.getByTestId('canvas-director-right').click()
  const field = other.getByTestId('camera-fov')
  await expect(field).toHaveValue('69')
  await field.fill('71')
  await expect(other.getByTestId('director-save-status')).toContainText('已保存')
  await page.getByTestId('camera-fov').fill('72')
  await expect(page.getByTestId('director-save-status')).toContainText('画布版本已变化')
  await expect(page.getByTestId('camera-fov')).toHaveValue('72')
  await expect(page.getByTestId('director-capture')).toBeDisabled()
  await page.getByTestId('director-stage').screenshot({ path: resolve(evidence, 'conflict.png') })
  await page.reload()
  await page.getByTestId('canvas-item').filter({ hasText: name }).click()
  await page.getByTestId('canvas-director-right').click()
  await expect(page.getByTestId('camera-fov')).toHaveValue('72')
  await expect(page.getByTestId('director-save-status')).toContainText('画布版本已变化')
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: '放弃本地修改并重载' }).click()
  await page.getByTestId('canvas-director-right').click()
  await expect(page.getByTestId('camera-fov')).toHaveValue('71')
}

test('IC-DIR-SAVE 连续编辑合并提交，断网草稿恢复仅同步当前节点', { timeout: 110000 }, async (t) => {
  const services = await directorServices()
  t.after(() => services.close())
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  await verifySave(browser, services)
  await verifyRevoked(browser, services)
})

async function verifyRevoked(browser: Browser, services: Awaited<ReturnType<typeof directorServices>>) {
  const user = await owner(services.apiBase, 'saveowner')
  const prior = await scene(user, '权限核对')
  const guest = await createSessionAccount(services.apiBase, 'saver@example.test', 'saver')
  const invitation = await inviteMember(
    services.apiBase,
    user.headers.Cookie,
    user.workspace,
    guest.email,
    'member',
  )
  await acceptInvitation(services.apiBase, guest.cookie, invitation)
  const context = await browser.newContext()
  const page = await context.newPage()
  await blockExternal(page, services.webBase, [])
  await loginBrowserAccount(page, services.webBase, guest.email)
  await page.goto(services.webBase + '/ic-001/canvas')
  await page.getByTestId('canvas-item').filter({ hasText: prior.name }).click()
  await page.getByTestId('canvas-director-right').click()
  const fov = page.getByTestId('camera-fov')
  await expect(fov).toBeVisible()
  await page.context().setOffline(true)
  await fov.fill('70')
  await expect(page.getByTestId('director-save-status')).toContainText('已本地暂存')
  const guestUrl = page.url()
  await updateMemberRole(services.apiBase, user.headers.Cookie, user.workspace, guest.userId, 'viewer')
  const puts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'PUT') puts.push(r.url())
  })
  await page.context().setOffline(false)
  await expect(page.getByTestId('director-overlay')).toHaveCount(0)
  await expect(page.getByTestId('canvas-director-right')).toBeDisabled()
  await removeMember(services.apiBase, user.headers.Cookie, user.workspace, guest.userId)
  await page.reload()
  await expect(page.getByTestId('director-overlay')).toHaveCount(0)
  await expect(page.getByTestId('canvas-archive-denied')).toBeVisible()
  await loginBrowserAccount(page, services.webBase, user.email)
  await page.goto(services.webBase + '/ic-001/canvas')
  await page.getByTestId('canvas-item').filter({ hasText: prior.name }).click()
  await page.getByTestId('canvas-director-right').click()
  await expect(fov).toHaveValue('45')
  await page.context().setOffline(true)
  const denied = await page.context().newPage()
  await denied.goto(guestUrl)
  await expect(denied.getByText('请联网后刷新画布，核对账号和草稿权限。')).toBeVisible()
  await expect(denied.getByTestId('director-overlay')).toHaveCount(0)
  await denied.close()
  await verifyQuota(page)
  assert.deepEqual(puts, [])
  assert.deepEqual(await read(user, prior.id), prior)
}

async function verifyQuota(page: Page) {
  const fov = page.getByTestId('camera-fov')
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('quota', 'QuotaExceededError')
    }
  })
  await fov.fill('73')
  await expect(page.getByTestId('director-save-status')).toContainText('本地暂存失败')
  page.once('dialog', (dialog) => {
    assert.match(dialog.message(), /丢失/u)
    void dialog.dismiss()
  })
  await page.getByTestId('director-close').click()
  await expect(fov).toHaveValue('73')
}

async function openRight(page: Page, name: string) {
  await page.getByTestId('canvas-item').filter({ hasText: name }).click()
  await page.getByTestId('canvas-director-right').click()
  await expect(page.getByTestId('camera-fov')).toBeVisible()
}

test('IC-DIR-SAVE 后开窗口保存不能清掉前窗草稿', { timeout: 90000 }, async (t) => {
  const services = await directorServices()
  t.after(() => services.close())
  const user = await owner(services.apiBase, 'windows')
  const prior = await scene(user, '同浏览器双窗')
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const context = await browser.newContext()
  const first = await context.newPage()
  await blockExternal(first, services.webBase, [])
  await loginBrowserAccount(first, services.webBase, user.email)
  const url = services.webBase + '/ic-001/canvas'
  await first.goto(url)
  await openRight(first, prior.name)
  await first.route('**/document', (route) => route.abort())
  await first.getByTestId('camera-fov').fill('62')
  await expect(first.getByTestId('director-save-status')).toContainText('保存失败')
  const second = await context.newPage()
  await second.goto(url)
  await openRight(second, prior.name)
  await expect(second.getByTestId('camera-fov')).toHaveValue('45')
  await second.getByTestId('camera-fov').fill('72')
  await expect(second.getByTestId('director-save-status')).toContainText('已保存')
  await first.close()
  await second.reload()
  await openRight(second, prior.name)
  await expect(second.getByTestId('camera-fov')).toHaveValue('62')
  await expect(second.getByTestId('director-save-status')).toContainText('画布版本已变化')
  assert.equal((await read(user, prior.id)).version, prior.version + 1)
})

async function watchExports(context: BrowserContext) {
  const exports: string[] = []
  await context.exposeFunction('recordExport', (kind: string) => exports.push(kind))
  await context.addInitScript(() => {
    for (const name of ['CompressionStream', 'VideoEncoder'] as const) {
      if (!window[name]) continue
      const record = (window as Window & { recordExport?: (name: string) => void }).recordExport
      Object.defineProperty(window, name, {
        value: new Proxy(window[name], {
          construct(target, args) {
            record?.(name)
            const instance: unknown = Reflect.construct(target, args)
            if (instance instanceof target) return instance
            throw new Error('编码器构造失败')
          },
        }),
      })
    }
  })
  return exports
}

test('IC-DIR-SAVE 持续离线刷新、关窗重开后继续编辑，重连仅保存文档', { timeout: 90000 }, async (t) => {
  const services = await directorServices()
  t.after(() => services.close())
  const user = await owner(services.apiBase, 'reload')
  const prior = await scene(user, '持续离线')
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const context = await browser.newContext()
  const page = await context.newPage()
  await blockExternal(page, services.webBase, [])
  await loginBrowserAccount(page, services.webBase, user.email)
  await page.goto(services.webBase + '/ic-001/canvas')
  await openRight(page, prior.name)
  const writes: string[] = []
  context.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (request.method() !== 'GET' && path !== '/api/ic/director/actor')
      writes.push(request.method() + ' ' + path)
  })
  const exports = await watchExports(context)
  await context.setOffline(true)
  await page.getByTestId('camera-fov').fill('62')
  await expect(page.getByTestId('director-save-status')).toContainText('已本地暂存')
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByTestId('director-close').click()
  await page.getByTestId('canvas-director-right').click()
  await expect(page.getByTestId('camera-fov')).toHaveValue('62')
  await page.reload()
  await expect(page.getByTestId('camera-fov')).toHaveValue('62')
  await page.getByTestId('camera-fov').fill('63')
  const url = page.url()
  await page.close()
  const reopened = await context.newPage()
  await reopened.goto(url)
  await expect(reopened.getByTestId('camera-fov')).toHaveValue('63')
  await expect(reopened.getByTestId('director-save-status')).toContainText('网络已断开')
  await reopened.screenshot({ path: resolve(evidence, 'offline-reopen.png') })
  assert.deepEqual(writes, [])
  await context.setOffline(false)
  await expect(reopened.getByTestId('director-save-status')).toContainText('已保存')
  assert.deepEqual(exports, [])
  assert.equal(writes.length, 1)
  assert.match(writes[0]!, /^PUT .*\/document$/u)
  const after = await read(user, prior.id)
  assert.equal(after.version, prior.version + 1)
  assert.deepEqual(after.document.nodes[0], prior.document.nodes[0])
  assert.equal(after.document.nodes.length, prior.document.nodes.length)
  assert.deepEqual(after.document.edges, prior.document.edges)
  assert.deepEqual(after.document.media, prior.document.media)
  await reopened.reload()
  await openRight(reopened, prior.name)
  await expect(reopened.getByTestId('camera-fov')).toHaveValue('63')
})
