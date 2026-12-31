import { build } from 'vite'
import { chromium, type Browser } from '@playwright/test'
import { afterAll, beforeAll, expect, test } from 'vitest'

const scripts = new Map<string, string>()
const clients = {
  shared: 'workspace-client',
  ic: 'canvas-archive-client',
  cy: 'project-history-client',
  jm: 'narration-recycle-client',
}

async function compile(side: 'html' | 'react') {
  const entry = Object.fromEntries(
    Object.entries(clients).map(([domain, client]) => [
      domain,
      'apps/web/lib/' + (side === 'html' ? 'business-api/' + domain : client) + '.ts',
    ]),
  )
  const result = await build({
    configFile: false,
    base: './',
    publicDir: false,
    envDir: false,
    logLevel: 'warn',
    build: { write: false, lib: { entry, formats: ['es'], fileName: (_, name) => name + '.js' } },
  })
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!('output' in bundle)) throw new Error('缺少 Vite 产物')
    for (const file of bundle.output) {
      if (file.type === 'chunk') scripts.set('/' + side + '/' + file.fileName, file.code)
    }
  }
}

let browser: Browser
beforeAll(async () => {
  await compile('html')
  await compile('react')
  browser = await chromium.launch()
})
afterAll(async () => browser?.close())

const origin = 'http://127.0.0.1'
const created = { status: 'ok', project: { id: 'prj_sample' } }

const groups = { shared: 'workspace', ic: 'canvas', cy: 'projectHistory', jm: 'recycle' }
type Scenario = {
  domain: keyof typeof clients
  actor?: boolean
  reply: { status: number; json: object } | 'timeout'
}

async function browserClientCall({
  domain,
  timeout,
  actor,
}: {
  domain: keyof typeof clients
  timeout: boolean
  actor: boolean
}) {
  type Call = (...args: unknown[]) => unknown
  const client: unknown = Reflect.get(window, 'client')
  function callable(value: unknown): value is Call {
    return typeof value === 'function'
  }
  function invoke(name: string, ...args: unknown[]) {
    if (!client || typeof client !== 'object') throw new Error('未加载客户端')
    const method: unknown = Reflect.get(client, name)
    if (!callable(method)) throw new Error('缺少公开方法 ' + name)
    return method(...args)
  }
  function run() {
    if (actor) return invoke('readActor')
    if (domain === 'ic') return invoke('renameCanvas', 'w/s', '图 #1', 7, '首页')
    if (domain === 'cy') {
      const base = invoke('projectHistoryBasePath', 'w/s', 'p?1')
      return invoke('fetchProjectHistoryList', base, { query: ' 画 +& ', deleted: true })
    }
    if (domain === 'jm') return invoke('restoreNarrationTask', 'w/s', 'p?1', 't/2', 3)
    return timeout ? invoke('readSession') : invoke('createProject', 'w/s', 'cy', '新工程')
  }
  try {
    const response = await run()
    if (!(response instanceof Response)) return response
    const json: unknown = await response.json()
    return { status: response.status, json }
  } catch (error) {
    if (error instanceof DOMException) return { thrown: error.name }
    if (!(error instanceof Error && 'code' in error && 'status' in error)) throw error
    return { thrown: error.name, code: error.code, status: error.status, message: error.message }
  }
}

async function observe(side: 'html' | 'react', { domain, reply, actor = false }: Scenario) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const requests: unknown[] = []
  const blocked: string[] = []
  const selection = side === 'html' ? 'api.' + groups[domain] : 'api'
  try {
    await context.routeWebSocket('**/*', async (socket) => {
      blocked.push(socket.url())
      await socket.close()
    })
    await context.route('**/*', (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin) {
        if (request.url() === origin + '/' && request.isNavigationRequest())
          return route.fulfill({
            contentType: 'text/html',
            body: `<!doctype html><script type="module">import * as api from "/${side}/${domain}.js"; window.client = ${selection}</script>`,
          })
        const script = url.pathname.startsWith('/' + side + '/') && scripts.get(url.pathname)
        if (script) return route.fulfill({ contentType: 'text/javascript', body: script })
        if (request.isNavigationRequest() && url.pathname === '/change-password') {
          requests.push([request.method(), url.pathname + url.search])
          // 保留当前文档，读取同时返回给调用方的画布错误。
          return route.fulfill({ status: 204 })
        }
        if (url.pathname.startsWith('/api/')) {
          requests.push([request.method(), url.pathname + url.search, request.postDataJSON()])
          // 保持路由挂起，交由客户端自身的 AbortSignal 中止。
          if (reply === 'timeout') return
          return route.fulfill(reply)
        }
      }
      blocked.push(request.url())
      return route.abort()
    })
    const page = await context.newPage()
    await page.goto(origin)
    const effect =
      domain === 'ic'
        ? page.waitForResponse(origin + '/change-password', { timeout: 3000 })
        : reply === 'timeout'
          ? page.waitForEvent('requestfailed', {
              predicate: (request) => request.url() === origin + '/api/workbench',
              timeout: 8000,
            })
          : undefined
    const [result] = await Promise.all([
      page.evaluate(browserClientCall, { domain, actor, timeout: reply === 'timeout' }),
      effect,
    ])
    return { requests, result, blocked }
  } finally {
    await context.close()
  }
}

async function compare(scenario: Scenario, requests: unknown[], result: unknown) {
  const [react, html] = await Promise.all([observe('react', scenario), observe('html', scenario)])
  expect(react).toEqual({ requests, result, blocked: [] })
  expect(html).toEqual(react)
}

test('SH-001 shared 创建项目只写入一次并返回新项目', async () => {
  await compare(
    { domain: 'shared', reply: { status: 201, json: created } },
    [['POST', '/api/workbench/workspaces/w%2Fs/workbenches/cy/projects', { name: '新工程' }]],
    { status: 201, json: created },
  )
})

test('SH-001 ic 重命名画布被拒后仅跳转一次到修改密码页', async () => {
  const json = { code: 'PASSWORD_CHANGE_REQUIRED', message: '请修改密码' }
  await compare(
    { domain: 'ic', reply: { status: 403, json } },
    [
      ['PATCH', '/api/ic/canvas/w%2Fs/canvases/%E5%9B%BE%20%231', { expectedVersion: 7, name: '首页' }],
      ['GET', '/change-password'],
    ],
    { ok: false, error: { status: 403, ...json } },
  )
})

test('SH-001 cy 编码历史检索条件并抛出项目权限错误', async () => {
  const json = { code: 'PROJECT_FORBIDDEN', message: '项目不可访问' }
  await compare(
    { domain: 'cy', reply: { status: 403, json } },
    [
      [
        'GET',
        '/api/workbench/workspaces/w%2Fs/workbenches/cy/projects/p%3F1/history?q=%E7%94%BB+%2B%26&deleted=1',
        null,
      ],
    ],
    { thrown: 'ProjectHistoryApiError', status: 403, ...json },
  )
})

test('SH-001 jm 恢复口播任务发生版本冲突时不重试写入', async () => {
  const json = { code: 'JM_TASK_CONFLICT', message: '任务已变化，请刷新后重试' }
  await compare(
    { domain: 'jm', reply: { status: 409, json } },
    [
      [
        'POST',
        '/api/workbench/workspaces/w%2Fs/workbenches/jm/projects/p%3F1/jm/tasks/t%2F2/restore',
        { expectedVersion: 3 },
      ],
    ],
    { thrown: 'NarrationClientError', status: 409, ...json },
  )
})

test('SH-001 shared 会话读取超时后中止且不重发', async () => {
  await compare({ domain: 'shared', reply: 'timeout' }, [['GET', '/api/workbench', null]], {
    thrown: 'TimeoutError',
  })
})

test('SH-001 双端只返回当前账号，不透传会话，拒绝空白身份和失权回执中的旧账号', async () => {
  for (const [status, value, id] of [
    [200, 'actor-a', 'actor-a'],
    [200, '   ', undefined],
    [403, 'old-actor', undefined],
  ] as const) {
    const json = {
      user: { id: value },
      session: { id: 'synthetic-session' },
      code: 'DENIED',
      message: '拒绝',
    }
    await compare(
      { domain: 'shared', actor: true, reply: { status, json } },
      [['GET', '/api/auth/get-session', null]],
      {
        status,
        ok: status === 200,
        id,
        error: status === 200 ? undefined : { code: 'DENIED', message: '拒绝' },
      },
    )
  }
})
