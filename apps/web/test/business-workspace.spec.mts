import { expect, test } from '@playwright/test'
import * as shared from '../lib/business-api/shared.ts'

const original = globalThis.fetch
const projects = '/api/workbench/workspaces/ws%2F%23/workbenches/jm/projects'

function requestBody(init?: RequestInit) {
  if (typeof init?.body !== 'string') throw Error('缺少 JSON 请求体')
  const body: unknown = JSON.parse(init.body)
  if (!body || typeof body !== 'object') throw Error('无效请求体')
  return body
}

test.afterEach(() => {
  globalThis.fetch = original
})

test('SH-007 封面路径逐段转义，拒绝访问时不显示预览', async () => {
  const url = shared.projectCover.coverPath('ws/#', 'jm', 'prj_?/%')
  expect(url).toBe(projects + '/prj_%3F%2F%25/deliveries/cover')
  globalThis.fetch = async () => new Response(null, { status: 403 })
  expect(await shared.projectCover.requestCover(url, new AbortController().signal)).toBe('预览无权限')
})

test('SH-001 详情使用注入的读取函数并传递取消', async () => {
  const controller = new AbortController()
  const denied = Response.json({ code: 'ACCESS_DENIED' }, { status: 403 })
  let signal: AbortSignal | null | undefined
  globalThis.fetch = async () => {
    throw Error('不应递归调用守卫')
  }
  const response = await shared.workspace.readWorkbenchDetail(
    'ws/#',
    'jm',
    controller.signal,
    async (url, init) => {
      expect(url).toBe(projects)
      expect(init?.method ?? 'GET').toBe('GET')
      expect(init).toMatchObject({ credentials: 'same-origin', cache: 'no-store', redirect: 'error' })
      signal = init?.signal
      return denied
    },
  )
  expect(response).toBe(denied)
  expect(signal?.aborted).toBe(false)
  controller.abort()
  expect(signal?.aborted).toBe(true)
})

for (const [code, message] of [
  ['PROJECT_CREATE_CONFLICT', '名称'],
  ['PROJECT_CREATE_DELETED', '已删除'],
] as const) {
  test(`SH-001 ${code} 提示核对，只有明确另建才换键`, async () => {
    const keys: string[] = []
    globalThis.fetch = async (url, init) => {
      if (url === '/api/workbench') return Response.json({ status: 'ok', user: { id: 'test' } })
      const body = requestBody(init)
      if (!('idempotencyKey' in body) || typeof body.idempotencyKey !== 'string') throw Error('缺少幂等键')
      keys.push(body.idempotencyKey)
      if (keys.length === 1) throw new TypeError('回执丢失')
      if (keys.at(-1) === keys[0]) return Response.json({ code }, { status: 409 })
      return Response.json({ status: 'ok', project: { id: 'prj_new' } }, { status: 201 })
    }
    const intent = shared.projectIntent.createProjectIntent()
    const submit = () => intent.submit('ws', 'cy', '海岸')
    await submit()
    const result = await submit()
    expect(result).toEqual({ error: expect.stringContaining(message) })
    expect(result).not.toEqual({ error: expect.stringContaining('重试') })
    expect(await submit()).toEqual(result)
    intent.reset()
    expect(await submit()).toEqual({ id: 'prj_new' })
    expect(keys[0]).toMatch(/^[A-Za-z0-9_-]{16,96}$/u)
    expect(keys.at(-1)).not.toBe(keys[0])
  })
}

test('SH-001 回执丢失后同键重放 201 打开原项目', async () => {
  const bodies: unknown[] = []
  globalThis.fetch = async (url, init) => {
    if (url === '/api/workbench') return Response.json({ status: 'ok', user: { id: 'test' } })
    bodies.push(requestBody(init))
    if (bodies.length === 1) throw new TypeError('回执丢失')
    return Response.json({ status: 'ok', project: { id: 'prj_first' } }, { status: 201 })
  }
  const intent = shared.projectIntent.createProjectIntent()
  expect(await intent.submit('ws', 'jm', ' 海岸 ')).toHaveProperty('error')
  expect(await intent.submit('ws', 'jm', '海岸')).toEqual({ id: 'prj_first' })
  expect(bodies).toEqual([{ name: '海岸', idempotencyKey: expect.any(String) }, bodies[0]])
})

test('SH-001 创建保留旧请求体，非法幂等键不发请求', async () => {
  const bodies: unknown[] = []
  globalThis.fetch = async (url, init) => {
    expect(url).toBe(projects)
    expect(init?.method).toBe('POST')
    bodies.push(requestBody(init))
    return Response.json({ status: 'ok', project: { id: 'prj_a' } }, { status: 201 })
  }
  const create = (key?: string) => shared.workspace.createProject('ws/#', 'jm', '海岸', key)
  await shared.workspace.createProject('ws/#', 'jm', '海岸')
  const min = 'Az_9-01234567890'
  const max = min.repeat(6)
  for (const key of [min, max]) expect((await create(key)).status).toBe(201)
  for (const key of ['', min.slice(1), max + 'a', min + '中', min + '/', min + '\n']) {
    await expect(create(key)).rejects.toThrow(/幂等键/u)
  }
  expect(bodies).toEqual([
    { name: '海岸' },
    { name: '海岸', idempotencyKey: min },
    { name: '海岸', idempotencyKey: max },
  ])
})
