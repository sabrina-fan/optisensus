import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { act, createElement } from 'react'

type JsdomInstance = {
  window: Window & typeof globalThis & { close: () => void }
}

type JsdomConstructor = new (
  html?: string,
  options?: { url?: string; pretendToBeVisual?: boolean },
) => JsdomInstance

const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: JsdomConstructor }

export type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

export type FetchCall = { url: string; method: string; init: RequestInit | undefined; call: number }
export type FetchRoute = (call: FetchCall) => Response | Promise<Response>

export function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

export function fetchMock(routes: Record<string, FetchRoute>) {
  const counts = new Map<string, number>()
  const mock = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = requestUrl(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const key = `${method} ${url}`
    const call = (counts.get(key) ?? 0) + 1
    counts.set(key, call)
    const route = routes[key]
    if (!route) throw new Error('未预期的请求：' + key)
    return await route({ url, method, init, call })
  }) as typeof fetch
  return {
    fetch: mock,
    count: (method: string, url: string): number => counts.get(`${method.toUpperCase()} ${url}`) ?? 0,
  }
}

export function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

export function cleanupBrowserGlobals(): void {
  const globals = globalThis as unknown as Record<string, unknown>
  delete globals.window
  delete globals.document
  delete globals.HTMLElement
  delete globals.IS_REACT_ACT_ENVIRONMENT
}

export type HookHandle<P, T> = {
  latest: () => T
  rerender: (value: P) => Promise<void>
  unmount: () => Promise<void>
}

export async function mountHook<P, T>(useHook: (props: P) => T, initial: P): Promise<HookHandle<P, T>> {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1/',
    pretendToBeVisual: true,
  })
  const globals = globalThis as unknown as Record<string, unknown>
  globals.window = dom.window
  globals.document = dom.window.document
  globals.HTMLElement = dom.window.HTMLElement
  globals.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const container = dom.window.document.getElementById('root')
  assert.ok(container)
  const root = createRoot(container)
  let latest!: T
  function Harness({ value }: { value: P }) {
    latest = useHook(value)
    return null
  }
  await act(async () => {
    root.render(createElement(Harness, { value: initial }))
  })
  return {
    latest: (): T => latest,
    rerender: async (value: P): Promise<void> => {
      await act(async () => {
        root.render(createElement(Harness, { value }))
      })
    },
    unmount: async (): Promise<void> => {
      await act(async () => {
        root.unmount()
      })
      dom.window.close()
    },
  }
}

export async function waitFor(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (check()) return
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    })
  }
  assert.fail('等待 React 状态更新超时')
}
