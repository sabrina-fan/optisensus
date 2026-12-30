import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const origin = 'https://project.test'
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u

async function mount(page: Page, entry: string) {
  const requests: { name: string; idempotencyKey: string }[] = []
  const session = { id: 'account-a', name: '测试', email: 'test@example.test' }
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = request.url()
    if (url === origin + '/')
      return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
    if (url === origin + '/api/workbench') return route.fulfill({ json: { status: 'ok', user: session } })
    if (url === origin + '/workbench/jm/projects/prj_1/narration?workspaceId=ws') {
      return route.fulfill({ contentType: 'text/html', body: '项目已打开' })
    }
    if (
      request.method() === 'POST' &&
      url === origin + '/api/workbench/workspaces/ws/workbenches/jm/projects'
    ) {
      requests.push(request.postDataJSON())
      if (requests.length === 4)
        return route.fulfill({ status: 201, json: { status: 'ok', project: { id: 'prj_1' } } })
      return route.fulfill({ status: 503, json: {} })
    }
    return route.abort()
  })
  await page.goto(origin)
  const input = fileURLToPath(new URL('./business-project-entry.tsx', import.meta.url))
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    oxc: { jsx: { runtime: 'automatic' } },
    plugins: [
      {
        name: 'project-entry',
        resolveId: (id) => (id === input ? id : null),
        load: (id) => (id === input ? entry : null),
      },
    ],
    build: { write: false, rolldownOptions: { input } },
  })
  if (Array.isArray(result) || !('output' in result)) throw Error('离线构建失败')
  for (const item of result.output) {
    if (item.type === 'asset' && typeof item.source === 'string')
      await page.addStyleTag({ content: item.source })
    if (item.type === 'chunk') await page.addScriptTag({ content: item.code, type: 'module' })
  }
  return requests
}

test('SH-001 表单手动重试复用键，取消后同名新建换键', async ({ page }) => {
  const requests = await mount(
    page,
    `
    import '@optisensus/ui/tokens.css'
    import '@optisensus/ui/styles.css'
    import { createRoot } from 'react-dom/client'
    import { NewProject } from '../app/workbench/NewProject.tsx'
    createRoot(document.querySelector('#root')).render(<NewProject workspaceId="ws" workspaceName="合成空间" workbench="jm" />)
  `,
  )
  async function open() {
    await page.getByRole('button', { name: '新建项目' }).click()
    await page.getByLabel('项目名称').fill('海岸')
  }
  async function submit() {
    await page.getByRole('button', { name: '创建并打开' }).click()
    await expect(page.getByRole('alert')).toHaveText('无法创建项目，请稍后重试。')
  }
  await open()
  await submit()
  expect(requests).toEqual([{ name: '海岸', idempotencyKey: expect.stringMatching(uuid) }])
  await submit()
  expect(requests).toEqual([requests[0], requests[0]])
  await page.getByRole('dialog').screenshot({ path: test.info().outputPath('retry.png') })
  await page.getByRole('button', { name: '取消' }).click()
  await open()
  await submit()
  expect(requests).toHaveLength(3)
  expect(requests[2]?.idempotencyKey).not.toBe(requests[0]?.idempotencyKey)
  await page.getByRole('button', { name: '创建并打开' }).click()
  await expect(page).toHaveURL(origin + '/workbench/jm/projects/prj_1/narration?workspaceId=ws')
  expect(requests[3]).toEqual(requests[2])
})

function requestBody(init?: RequestInit) {
  if (typeof init?.body !== 'string') throw Error('缺少 JSON 请求体')
  const body: unknown = JSON.parse(init.body)
  if (!body || typeof body !== 'object') throw Error('无效请求体')
  return body
}

test('SH-001 无框架入口排他提交，断网和损坏的成功响应只允许原账号手动重试', async () => {
  const { createProjectIntent } = await import('../lib/project-intent.ts')
  const original = globalThis.fetch
  const keys: string[] = []
  let id = 'a'
  globalThis.fetch = async (url, init) => {
    if (url === '/api/workbench') return Response.json({ status: 'ok', user: { id } })
    const body = requestBody(init)
    if (!('idempotencyKey' in body) || typeof body.idempotencyKey !== 'string') throw Error('缺少建项键')
    keys.push(body.idempotencyKey)
    if (keys.length === 1) throw new TypeError('offline')
    if (keys.length === 2) return new Response('{', { status: 201 })
    return Response.json({ status: 'ok', project: { id: 'prj_1' } }, { status: 201 })
  }
  try {
    const intent = createProjectIntent()
    const submit = () => intent.submit('ws', 'cy', '海岸')
    const first = submit()
    expect(await submit()).toEqual({ busy: true })
    expect(await first).toHaveProperty('error')
    expect(keys).toEqual([expect.stringMatching(uuid)])
    expect(await submit()).toHaveProperty('error')
    expect(keys).toEqual([keys[0], keys[0]])
    id = ''
    expect(await submit()).toHaveProperty('error')
    id = 'b'
    expect(await submit()).toHaveProperty('error')
    expect(keys).toHaveLength(2)
    intent.reset()
    expect(await submit()).toEqual({ id: 'prj_1' })
    expect(keys[2]).not.toBe(keys[0])
    expect(await submit()).toEqual({ id: 'prj_1' })
    expect(keys[3]).not.toBe(keys[2])
  } finally {
    globalThis.fetch = original
  }
})

test('SH-001 换空间、工作台、名称或收到明确拒绝后换键，旧调用仍只发送名称', async () => {
  const { createProjectIntent } = await import('../lib/project-intent.ts')
  const { createProject } = await import('../lib/workspace-client.ts')
  const original = globalThis.fetch
  const bodies: object[] = []
  globalThis.fetch = async (url, init) => {
    if (url === '/api/workbench') return Response.json({ status: 'ok', user: { id: 'a' } })
    bodies.push(requestBody(init))
    return Response.json({}, { status: bodies.length === 5 ? 400 : 502 })
  }
  try {
    const intent = createProjectIntent()
    await intent.submit('ws', 'cy', '海岸')
    await intent.submit('ws', 'cy', '海岸')
    await intent.submit('ws2', 'cy', '海岸')
    await intent.submit('ws2', 'jm', '海岸')
    await intent.submit('ws2', 'jm', '港湾')
    await intent.submit('ws2', 'jm', '港湾')
    const keys = bodies.map((body) => ('idempotencyKey' in body ? body.idempotencyKey : undefined))
    expect(keys).toHaveLength(6)
    for (const key of keys) expect(key).toMatch(uuid)
    expect(keys[0]).toBe(keys[1])
    expect(new Set(keys).size).toBe(5)
    await createProject('ws', 'jm', '原调用')
    expect(bodies[6]).toEqual({ name: '原调用' })
  } finally {
    globalThis.fetch = original
  }
})
