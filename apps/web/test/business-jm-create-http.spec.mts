import { fileURLToPath } from 'node:url'
import { expect, test, type Page, type Request } from '@playwright/test'
import { build } from 'vite'
import { singlePortrait } from '../../api/test/support/jm-008-synthetic-portrait.mts'
import { narrationTasksPath } from '../lib/narration-client.ts'
import type { JmTask } from '../lib/narration-types.ts'
import { sha256HexOf } from '../lib/upload-stream.ts'
import { blockExternal } from './support/identity-web-support.mts'
import { createLibrary } from './support/jm-001-narration-web-fixtures.mts'
import { loginNarration, waitNarrationPage } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { revokeEntitlement } from './support/permissions-web-api.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

type Jm = typeof import('../lib/business-api/jm.ts')
type Host = { jm: Jm; api: ReturnType<Jm['narration']['createNarrationApi']>; lost?: string }
type Kind = 'tour' | 'narration'
type Body = { idempotencyKey: string; kind: Kind; name: string; script: string }
const script = '走进清晨的样板间，窗外是刚刚亮起的城市。'
const title = (kind: Kind) => (kind === 'tour' ? '清晨带看' : '清晨口播')

async function buildEntry() {
  const entry = fileURLToPath(new URL('../lib/business-api/jm.ts', import.meta.url))
  const output = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, name: 'jm', formats: ['iife'] } },
  })
  const bundle = (Array.isArray(output) ? output : [output])
    .flatMap((result) => ('output' in result ? result.output : []))
    .find((item) => item.type === 'chunk' && item.isEntry)
  if (bundle?.type !== 'chunk') throw new Error('缺少 JM 浏览器入口')
  return bundle.code
}

async function htmlEntry(page: Page, services: NarrationWebServices, code: string) {
  const url = services.webBase + '/jm-create.html'
  await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.route(url + '.js', (route) => route.fulfill({ contentType: 'text/javascript', body: code }))
  await page.goto(url)
  await bindHtml(page, services)
}

async function bindHtml(page: Page, { workspaceId, projectId, ownerUserId }: NarrationWebServices) {
  const actor = sha256HexOf(new TextEncoder().encode(ownerUserId))
  await page.addScriptTag({ url: page.url() + '.js' })
  await page.evaluate(
    ({ workspaceId, projectId, actor }) => {
      const host = window as unknown as Host
      host.jm.narration.openNarrationSession(workspaceId, projectId, actor, (reason) => {
        host.lost = reason
      })
      host.api = host.jm.narration.createNarrationApi(workspaceId, projectId)
    },
    { workspaceId, projectId, actor },
  )
}

async function fill(page: Page, kind: Kind) {
  if (kind === 'tour') {
    await page.getByTestId('narration-task-kind').selectOption('tour')
    await page.getByTestId('tour-notes').fill('从玄关走到落地窗')
  }
  await page.getByTestId('narration-task-name').fill(title(kind))
  await page.getByTestId('narration-task-script').fill(script)
}

async function dropReceipt(page: Page, url: string, send: () => Promise<void>) {
  let first!: JmTask
  let body!: Body
  await page.route(url, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    body = route.request().postDataJSON() as Body
    const response = await route.fetch({ maxRetries: 0, maxRedirects: 0 })
    expect(response.status()).toBe(201)
    first = ((await response.json()) as { task: JmTask }).task
    await route.abort('connectionreset')
  })
  await send()
  await page.unroute(url)
  expect(body.idempotencyKey).toMatch(/^[A-Za-z0-9_-]{16,96}$/u)
  return { first, body }
}

function expectCreatedTask(first: JmTask, kind: Kind, libraryId: string) {
  expect(first).toMatchObject({
    kind,
    name: title(kind),
    script,
    version: 2,
    libraryId,
    media: { person: { sourceLibraryId: libraryId }, voice: { sourceLibraryId: libraryId } },
  })
  if (kind === 'tour') expect(first.tour_settings?.notes).toBe('从玄关走到落地窗')
}

async function reactReplay(page: Page, services: NarrationWebServices, kind: Kind, libraryId: string) {
  const { webBase, workspaceId, projectId, assets } = services
  const url = webBase + narrationTasksPath(workspaceId, projectId)
  const headers = { Origin: webBase }
  const set = await page.request.post(
    webBase + '/api/workbench/workspaces/' + workspaceId + '/workbenches/jm/jm/library/default',
    { headers, data: { libraryId } },
  )
  expect(set.status()).toBe(200)
  await openNarrationPage(page, services, true)
  await page.getByTestId(kind === 'tour' ? 'narration-tour-new' : 'narration-task-new').click()
  await fill(page, kind)
  const before = assets.holdEvents.length
  const save = page.getByTestId('narration-task-save')
  const writes: Request[] = []
  function record(request: Request) {
    if (request.url() === url && request.method() === 'POST') writes.push(request)
  }
  page.on('request', record)
  const { first, body } = await dropReceipt(page, url, async () => {
    await save.click()
    await expect(page.getByTestId('narration-notice')).toHaveAttribute('data-tone', 'error')
  })
  expectCreatedTask(first, kind, libraryId)
  await page.reload()
  await waitNarrationPage(page, services, true)
  await fill(page, kind)
  expect(writes).toHaveLength(1)
  const replay = await clickAndAwait(page, save, 'POST', '/jm/tasks', 201)
  page.off('request', record)
  expect(writes).toHaveLength(2)
  expect(replay.request().postDataJSON()).toEqual(body)
  expect(await replay.json()).toMatchObject({ task: first })
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
  await expect(page.getByTestId('narration-task-item').filter({ hasText: title(kind) })).toHaveCount(1)
  expect(assets.holdEvents.slice(before).map((item) => item.action)).toEqual(['acquire', 'acquire'])
  await services.screenshot(page, kind + '.png')
  if (kind === 'narration') {
    const revised = '新版文案，补充阳台视野。'
    await page.getByTestId('narration-task-script').fill(revised)
    const put = await clickAndAwait(page, save, 'PUT', '/tasks/' + first.id, 200)
    expect(put.request().postDataJSON()).not.toHaveProperty('idempotencyKey')
    const latest = await page.request.post(url, { headers, data: body })
    expect(latest.status()).toBe(201)
    expect(await latest.json()).toMatchObject({ task: { id: first.id, script: revised, version: 3 } })
    expect(assets.holdEvents).toHaveLength(before + 2)
  }
  await page.getByTestId(kind === 'tour' ? 'narration-tour-new' : 'narration-task-new').click()
  await fill(page, kind)
  const next = await clickAndAwait(page, save, 'POST', '/jm/tasks', 201)
  const another = next.request().postDataJSON() as Body
  expect(another.idempotencyKey).not.toBe(body.idempotencyKey)
  expect(another).toEqual({ ...body, idempotencyKey: another.idempotencyKey })
  expect(((await next.json()) as { task: JmTask }).task.id).not.toBe(first.id)
  expect(assets.holdEvents).toHaveLength(before + 4)
  return first
}

function submit(html: Page, content = script) {
  return html.evaluate((content) => {
    const { jm, api } = window as unknown as Host
    const form = {
      ...jm.form.emptyNarrationForm(),
      kind: 'tour' as const,
      name: '独立带看',
      script: content,
    }
    return api.save(null, form, [], '同一带看新稿')
  }, content)
}

async function concurrentHtml(html: Page, peer: Page, services: NarrationWebServices, libraryId: string) {
  const before = services.assets.holdEvents.length
  const writes: Body[] = []
  for (const tab of [html, peer]) {
    tab.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/jm/tasks'))
        writes.push(request.postDataJSON() as Body)
    })
  }
  const [one, two] = await Promise.all([submit(html), submit(peer)])
  expect(one.id).toBe(two.id)
  expect(writes).toHaveLength(2)
  expect(writes[0]).toEqual(writes[1])
  const read = await html.evaluate((id) => (window as unknown as Host).api.task(id), one.id)
  expect(read).toMatchObject({ libraryId, version: 2, script, kind: 'tour' })
  expect(services.assets.holdEvents).toHaveLength(before + 2)
  expect(await html.evaluate(() => (window as unknown as Host).api.list())).toHaveLength(5)
  const url = services.webBase + narrationTasksPath(services.workspaceId, services.projectId)
  const { first } = await dropReceipt(html, url, async () => {
    await expect(submit(html, '从露台开始带看。')).rejects.toThrow()
  })
  await html.reload()
  await bindHtml(html, services)
  expect(writes).toHaveLength(3)
  const changed = await submit(html, '从露台开始带看。')
  expect(changed.id).toBe(first.id)
  expect(writes[3]).toEqual(writes[2])
  expect(changed.id).not.toBe(one.id)
  expect(changed.script).toBe('从露台开始带看。')
  expect(writes[2]?.idempotencyKey).not.toBe(writes[0]?.idempotencyKey)
  expect(services.assets.holdEvents).toHaveLength(before + 4)
  return { body: writes[0]!, task: read, active: writes[2]! }
}

async function lateReceipt(html: Page, services: NarrationWebServices, url: string) {
  const context = html.context()
  const owner = (await context.cookies(services.webBase)).find((c) => c.name === 'better-auth.session_token')!
  const before = services.assets.holdEvents.length
  let sent = 0
  await html.route(url, async (route) => {
    sent++
    const response = await route.fetch({ maxRetries: 0, maxRedirects: 0 })
    expect(response.status()).toBe(201)
    await context.addCookies([{ ...owner, value: services.viewerCookie.slice(owner.name.length + 1) }])
    await route.fulfill({ response })
  })
  try {
    await expect(submit(html)).rejects.toThrow()
    expect(await html.evaluate(() => (window as unknown as Host).lost)).toBe('changed')
    await expect(submit(html)).rejects.toThrow()
    expect(sent).toBe(1)
    expect(services.assets.holdEvents).toHaveLength(before)
  } finally {
    await html.unroute(url)
    await context.addCookies([owner])
  }
}

async function rejectReplays(
  page: Page,
  services: NarrationWebServices,
  url: string,
  { task, body, active }: { task: JmTask; body: Body; active: Body },
) {
  const { webBase, apiBase, ownerCookie, workspaceId, assets } = services
  const headers = { Origin: webBase }
  const post = (data: Body) => page.request.post(url, { headers, data })
  const before = assets.holdEvents.length
  const invalid = await post({ ...body, idempotencyKey: 'short' })
  expect(invalid.status()).toBe(400)
  expect(await invalid.json()).toMatchObject({ code: 'INVALID_JM_INPUT' })
  const different = await post({ ...body, script: '同键异文' })
  expect(different.status()).toBe(409)
  expect(await different.json()).toMatchObject({ code: 'JM_TASK_CONFLICT' })
  expect(assets.holdEvents).toHaveLength(before)
  const removed = await page.request.post(url + '/' + task.id + '/delete', {
    headers,
    data: { confirmed: true, expectedVersion: task.version },
  })
  expect(removed.status()).toBe(200)
  const held = assets.holdEvents.length
  const deleted = await post(body)
  expect(deleted.status()).toBe(409)
  expect(await deleted.json()).toMatchObject({ code: 'JM_TASK_CONFLICT' })
  const remaining = await page.evaluate(() => (window as unknown as Host).api.list())
  expect(remaining).toHaveLength(5)
  expect(remaining.some((item) => item.id === task.id)).toBe(false)
  await revokeEntitlement(apiBase, ownerCookie, workspaceId, 'jm')
  expect((await post(active)).status()).toBe(403)
  expect(assets.holdEvents).toHaveLength(held)
}

test('JM-001/007 正式编辑器与独立 HTML 断回执重放、默认库及授权', async ({ page, context }) => {
  const services = await startNarrationWebServices({ batch: 'jmcreate', screenshotDir: '.cache/jm-create' })
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [services.assetsBase])
    await loginNarration(page, services)
    const narration = await reactReplay(page, services, 'narration', services.authorizedLibraryId)
    const library = await createLibrary(services.apiBase, services.ownerCookie, services.workspaceId, {
      name: '合成带看素材',
      validUntil: null,
      tourPortrait: singlePortrait(),
    })
    const tour = await reactReplay(page, services, 'tour', library)
    const html = await context.newPage()
    const peer = await context.newPage()
    const code = await buildEntry()
    await Promise.all([htmlEntry(html, services, code), htmlEntry(peer, services, code)])
    const read = (id: string) => html.evaluate((id) => (window as unknown as Host).api.task(id), id)
    expect(await read(narration.id)).toMatchObject({ version: 3, script: '新版文案，补充阳台视野。' })
    expect(await read(tour.id)).toMatchObject({
      version: 2,
      tour_settings: { notes: '从玄关走到落地窗' },
    })
    const url = services.webBase + narrationTasksPath(services.workspaceId, services.projectId)
    const created = await concurrentHtml(html, peer, services, library)
    await lateReceipt(html, services, url)
    await rejectReplays(peer, services, url, created)
    expect(services.simulator.operations.filter((op) => op.kind === 'submit')).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
