import { asRecord } from '../lib/identity-client.ts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  assignMemberByEmail,
} from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { blockExternal } from './support/identity-web-support.mts'
import { startAssistantWebServices, type AssistantWebServices } from './support/ic-010-assistant-services.mts'
import { loginAssistantOwner } from './support/ic-010-assistant-web-flow.mts'

function canvasId(value: unknown) {
  const id = asRecord(asRecord(value)?.canvas)?.id
  if (typeof id !== 'string' || !id) throw Error('创建回执缺少画布编号')
  return id
}
function turn(value: unknown) {
  const body = asRecord(value)
  const messages = body?.messages
  const content = Array.isArray(messages) ? asRecord(messages[0])?.content : undefined
  const key = body?.idempotencyKey
  if (typeof content !== 'string' || typeof key !== 'string' || !key) throw Error('助手请求缺少原文或请求键')
  return { content, key }
}
let services: AssistantWebServices
const question = '清晨的海岸\n第二幕保留海鸥，画幅 3:2。'
const output = '../../.cache/prompt/'
test.beforeAll(async () => {
  services = await startAssistantWebServices()
})
test.afterAll(async () => {
  await services?.close()
})
async function host(page: Page) {
  const bundles = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL('./support/ic-prompt-start.ts', import.meta.url)),
        formats: ['es'],
        fileName: () => 'start.js',
      },
    },
  })
  const bundle = Array.isArray(bundles) ? bundles[0] : bundles
  if (!bundle || !('output' in bundle)) throw Error('未生成独立页面脚本')
  const script = bundle.output.find((item) => item.type === 'chunk' && item.isEntry)
  if (script?.type !== 'chunk') throw Error('缺少创作入口')
  await page.route(services.webBase + '/start.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: script.code }),
  )
  const body = await readFile(new URL('./ic-prompt-start.html', import.meta.url), 'utf8')
  await page.route('**/ic-prompt-start.html*', (r) => r.fulfill({ contentType: 'text/html', body }))
  await page.goto(services.webBase + '/ic-prompt-start.html?workspaceId=' + services.workspaceId)
}
async function home(page: Page) {
  await page
    .getByTestId('workbench-link')
    .getByRole('link', { name: /无限画布/ })
    .click()
  await expect(page.getByRole('button', { name: '新建画布', exact: true })).toBeVisible()
}
for (const html of [true, false]) {
  const entry = html ? 'HTML' : 'React'
  test(entry + ' 多行原文只创建和发送一次', async ({ page }) => {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await loginAssistantOwner(page, services)
    if (html) await host(page)
    else await home(page)
    const input = page.getByRole('textbox', { name: '创作需求' })
    await expect(input).toBeVisible()
    const button = page.getByRole('button', { name: '开始创作' })
    const count = invocations().length
    const creates: string[] = []
    const messages: string[] = []
    page.on('request', (r) => {
      if (r.method() !== 'POST') return
      if (r.url().endsWith('/canvases')) creates.push(r.url())
      if (r.url().endsWith('/assistant/run')) messages.push(turn(r.postDataJSON()).content)
    })
    await input.fill('  \n ')
    await expect(button).toBeDisabled()
    await input.fill(question)
    await page.screenshot({ path: output + entry + '-home.png' })
    await button.evaluate((b) => {
      ;(b as HTMLButtonElement).click()
      ;(b as HTMLButtonElement).click()
    })
    await expect(page.getByRole('article').filter({ hasText: '第二幕保留海鸥' })).toBeVisible({
      timeout: 15000,
    })
    expect(decodeURIComponent(page.url())).not.toContain('清晨')
    await page.screenshot({ path: output + entry + '-sent.png' })
    await page.reload()
    if (!html && !(await page.getByTestId('assistant-run-panel').isVisible()))
      await page.getByTestId('canvas-assistant-link').click()
    await expect(page.getByRole('article').filter({ hasText: '第二幕保留海鸥' })).toHaveCount(1)
    expect(creates).toHaveLength(1)
    expect(messages).toEqual([question])
    expect(invocations().slice(count)).toHaveLength(1)
    const body = invocations()[count]!.body as { input: { messages: { content: string }[] } }
    expect(body.input.messages.at(-1)?.content).toContain(question)
    if (!html)
      await expect(page.getByRole('article').getByText('清晨的海岸', { exact: false })).toHaveCSS(
        'white-space',
        'pre-wrap',
      )
    expect(blocked).toEqual([])
  })
}
test('创建回执按请求键收敛，并发重放和拒绝', async () => {
  const url =
    services.apiBase + '/v1/workbench/workspaces/' + services.workspaceId + '/workbenches/ic/canvases'
  const requestId = crypto.randomUUID()
  function create(cookie: string, key: string, name = '未命名画布') {
    return fetch(url, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: key, name }),
    })
  }
  const list = async () => {
    const response = await fetch(url, { headers: { Cookie: services.ownerCookie } })
    const items = asRecord(await response.json())?.canvases
    if (!Array.isArray(items)) throw Error('画布列表无效')
    return items.length
  }
  const before = await list()
  const replies = await Promise.all([
    create(services.ownerCookie, requestId),
    create(services.ownerCookie, requestId),
  ])
  expect(replies.map((r) => r.status)).toEqual([201, 201])
  const first = canvasId(await replies[0]!.json())
  expect(canvasId(await replies[1]!.json())).toBe(first)
  expect((await create(services.memberCookie, requestId)).status).toBe(403)
  expect((await create(services.ownerCookie, requestId, '不同名称')).status).toBe(400)
  expect((await create(services.ownerCookie, '')).status).toBe(400)
  expect(await list()).toBe(before + 1)
})

function invocations() {
  return services.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
}
async function openStart(page: Page, html: boolean) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services.webBase, services.ownerCookie)
  if (html) await host(page)
  else await page.goto(services.webBase + '/workbench/ic?workspaceId=' + services.workspaceId)
  return blocked
}

for (const html of [true, false]) {
  const entry = html ? 'HTML' : 'React'
  test(entry + ' 创建和助手回执丢失后恢复原单', async ({ page }) => {
    const blocked = await openStart(page, html)
    const input = page.getByRole('textbox', { name: '创作需求' })
    const button = page.getByRole('button', { name: '开始创作' })
    const ids: string[] = []
    const keys: string[] = []
    const seen: string[] = []
    const count = invocations().length
    await page.route('**/canvases', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      const response = await route.fetch()
      ids.push(canvasId(await response.json()))
      if (ids.length === 1) return route.abort()
      return route.fulfill({ response })
    })
    await page.route('**/assistant/run', async (route) => {
      keys.push(turn(route.request().postDataJSON()).key)
      seen.push('run')
      if (keys.length === 1) return route.fulfill({ status: 503, json: { message: '合成发送失败' } })
      const response = await route.fetch()
      expect(response.ok()).toBeTruthy()
      return route.abort()
    })
    page.on('request', (r) => {
      if (r.url().endsWith('/assistant/history')) seen.push('history')
    })
    await input.fill(question)
    await button.click()
    await expect(button).toBeEnabled()
    await expect(input).toHaveValue(question)
    await page.reload()
    await expect(input).toHaveValue(question)
    await button.click()
    const retry = page.getByRole('button', { name: '重试发送' })
    await expect(retry).toBeVisible()
    expect(ids).toEqual([ids[0], ids[0]])
    expect(page.url()).toContain(ids[0]!)
    await page.screenshot({ path: output + entry + '-retry.png' })
    await retry.click()
    await expect.poll(() => keys.length).toBe(2)
    await expect(retry).toBeVisible()
    expect(seen.slice(0, 3)).toEqual(['run', 'history', 'run'])
    expect(keys[1]).toBe(keys[0])
    await page.reload()
    await expect(page.getByRole('article').filter({ hasText: '第二幕保留海鸥' })).toBeVisible({
      timeout: 12000,
    })
    await page.goBack()
    await expect(input).toHaveValue('')
    expect(ids).toHaveLength(2)
    expect(keys).toHaveLength(2)
    expect(invocations().slice(count)).toHaveLength(1)
    expect(blocked).toEqual([])
  })
}

test('请求键不跨账号或空间，未开通不能建项', async () => {
  const { apiBase, workspaceId, ownerCookie, email } = services
  const writer = await createSessionAccount(apiBase, 'ic-prompt-writer@example.test', '创作成员')
  await assignMemberByEmail(apiBase, workspaceId, writer.email, 'member')
  const other = await createWorkspace(apiBase, email, '第二空间')
  const requestId = crypto.randomUUID()
  const create = async (ws: string, cookie: string) =>
    fetch(apiBase + '/v1/workbench/workspaces/' + ws + '/workbenches/ic/canvases', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, name: '未命名画布' }),
    })
  expect([403, 404]).toContain((await create(other, ownerCookie)).status)
  await grantEntitlement(apiBase, ownerCookie, other, 'ic')
  const ids = new Set<string>()
  for (const response of await Promise.all([
    create(workspaceId, writer.cookie),
    create(workspaceId, ownerCookie),
    create(other, ownerCookie),
  ])) {
    expect(response.status).toBe(201)
    ids.add(canvasId(await response.json()))
  }
  expect(ids.size).toBe(3)
})

for (const html of [true, false]) {
  test((html ? 'HTML' : 'React') + ' 切换账号后忽略迟到的创建回执，只读不续发', async ({ page }) => {
    const blocked = await openStart(page, html)
    const count = invocations().length
    let sends = 0
    page.on('request', (r) => {
      if (r.url().endsWith('/assistant/run')) sends++
    })
    await page.route('**/canvases', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      const response = await route.fetch()
      expect(response.status()).toBe(201)
      await login(page, services.webBase, services.memberCookie)
      await route.fulfill({ response })
    })
    await page.getByRole('textbox', { name: '创作需求' }).fill(question)
    await page.getByRole('button', { name: '开始创作' }).click()
    await expect(page.getByText(/账号已切换|登录状态|重新登录|账号发生|会话已/).first()).toBeVisible({
      timeout: 8000,
    })
    expect(page.url()).not.toContain('canvasId=')
    await page.reload()
    if (html) await expect(page.locator('output')).toHaveText('无权创建画布')
    else await expect(page.getByText('只读', { exact: false }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: '开始创作' })).toHaveCount(0)
    expect(sends).toBe(0)
    expect(invocations()).toHaveLength(count)
    expect(blocked).toEqual([])
  })
}

test('切换空间后不续发原空间的创建请求，保留空白新建', async ({ page }) => {
  const { apiBase, webBase, email, ownerCookie } = services
  const other = await createWorkspace(apiBase, email, '海风工作室')
  await grantEntitlement(apiBase, ownerCookie, other, 'ic')
  const blocked = await openStart(page, false)
  const count = invocations().length
  let ready!: () => void
  const arrived = new Promise<void>((resolve) => {
    ready = resolve
  })
  const destination = webBase + '/workbench/ic?workspaceId=' + other
  const posts: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST' && /\/(canvases|assistant\/run)$/u.test(req.url())) posts.push(req.url())
  })
  await page.route('**/canvases', async (route) => {
    if (route.request().method() !== 'POST' || !route.request().url().includes(services.workspaceId))
      return route.fallback()
    const response = await route.fetch()
    expect(response.status()).toBe(201)
    ready()
    await page.waitForURL(destination)
    await route.fulfill({ response })
  })
  await page.getByRole('textbox', { name: '创作需求' }).fill(question)
  await page.getByRole('button', { name: '开始创作' }).click()
  await arrived
  await page.goto(destination)
  await expect(page.getByRole('textbox', { name: '创作需求' })).toHaveValue('')
  await page.getByRole('button', { name: '新建画布', exact: true }).click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  expect(new URL(page.url()).searchParams.get('workspaceId')).toBe(other)
  expect(posts).toEqual(
    [services.workspaceId, other].map((id) => webBase + '/api/ic/canvas/' + id + '/canvases'),
  )
  expect(invocations()).toHaveLength(count)
  expect(blocked).toEqual([])
})
