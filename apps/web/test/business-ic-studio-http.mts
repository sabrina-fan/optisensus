import { test as base } from '@playwright/test'

export const icPath = '/api/workbench/workspaces/w%201/workbenches/ic'
export const projectPath = icPath + '/projects/p%202'
export const now = '2026-01-02T10:00:00Z'
export const denied = { code: 'ACCESS_DENIED', message: '授权失效' }

type Exchange = { method: string; url: string; body: unknown; request: Request }
type LocalApi = {
  calls: Exchange[]
  readonly requests: unknown[][]
  respond: (...responses: Response[]) => void
}

export const test = base.extend<{ api: LocalApi }>({
  api: async ({ baseURL }, use) => {
    const origin = new URL(baseURL ?? 'https://studio.invalid').origin
    const original = globalThis.fetch
    const calls: Exchange[] = []
    const replies: Response[] = []
    globalThis.fetch = async (input, init) => {
      const request = new Request(input instanceof Request ? input : new URL(input, origin), init)
      const url = request.url.startsWith(origin + '/') ? request.url.slice(origin.length) : request.url
      const data = await request.clone().text()
      const body: unknown =
        request.headers.get('content-type')?.includes('application/json') && data ? JSON.parse(data) : data
      calls.push({ method: request.method, url, body, request })
      return replies.shift() ?? new Response(null, { status: 500 })
    }
    try {
      await use({
        calls,
        get requests() {
          return calls.map((c) => [c.method, c.url, c.body])
        },
        respond: (...responses) => replies.push(...responses),
      })
    } finally {
      globalThis.fetch = original
    }
  },
})
