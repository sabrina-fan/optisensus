import { expect, test as base } from '@playwright/test'

export const bench = '/api/workbench/workspaces/team%2F1/workbenches/ic'
export const project = bench + '/projects/p%202'
export const workspaceId = 'team/1'
export const projectId = 'p 2'
export const date = '2026-12-01T00:00:00Z'

export const invocation = {
  invocationId: 'inv/1',
  status: 'running',
  purpose: 'media.generate',
  profileKey: 'studio',
  configVersion: 4,
  provider: 'http',
  modelId: 'model-a',
  credentialAlias: 'test',
  parameters: { prompt: '山谷' },
  inputDigest: 'a'.repeat(64),
  providerRequestId: 'req1',
  cancelRequested: false,
  output: null,
  error: null,
  usage: null,
  createdAt: date,
  updatedAt: date,
  completedAt: null,
}

export function reply(fields = {}) {
  return Response.json({ status: 'ok', ...fields })
}

type Exchange = {
  method: 'GET' | 'POST' | 'PUT'
  url: string
  body?: unknown
  response: Response
  isolated?: boolean
  redirect?: RequestRedirect
}

function checkTransport(req: Request, route: Exchange) {
  expect.soft(req.credentials).toBe(route.isolated ? 'omit' : 'same-origin')
  expect.soft(req.cache).toBe('no-store')
  if (route.isolated || route.redirect) expect.soft(req.redirect).toBe(route.redirect ?? 'error')
  if (req.url.includes('/models/generate')) expect.soft(req.headers.get('X-Optisensus-Money')).toBe('CNY')
}

async function checkBody(req: Request, route: Exchange) {
  const content = await req.text()
  if (route.body !== undefined && req.method === 'POST')
    expect.soft(req.headers.get('content-type')).toContain('application/json')
  expect
    .soft(content ? (req.method === 'PUT' ? content : JSON.parse(content)) : undefined)
    .toEqual(route.body)
}

export const test = base.extend<{ serve: (exchange: Exchange) => void }>({
  serve: async ({ baseURL }, use) => {
    const origin = baseURL ?? 'https://local.invalid'
    const original = globalThis.fetch
    const pending: Exchange[] = []
    const unexpected: string[] = []
    globalThis.fetch = async (input, init) => {
      const req = new Request(input instanceof Request ? input : new URL(input, origin), init)
      const index = pending.findIndex(
        (e) => e.method === req.method && new URL(e.url, origin).href === req.url,
      )
      if (index === -1) {
        unexpected.push(req.method + ' ' + req.url)
        return new Response(null, { status: 500 })
      }
      const [route] = pending.splice(index, 1)
      if (!route) throw new Error('缺少本地响应')
      checkTransport(req, route)
      await checkBody(req, route)
      return route.response
    }
    try {
      await use((route) => pending.push(route))
    } finally {
      globalThis.fetch = original
      expect(unexpected).toEqual([])
      expect(pending.map((e) => e.method + ' ' + e.url)).toEqual([])
    }
  },
})
export { expect }
export type Serve = (exchange: Exchange) => void
