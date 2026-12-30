import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { accessGuard } from '../lib/business-api/shared.ts'
import type { WorkbenchDetail } from '../lib/workbench-model.ts'

const projects = '/api/workbench/workspaces/w/workbenches/jm/projects'
const detail: WorkbenchDetail = {
  workspace: { id: 'w', name: '样例' },
  workbench: 'jm',
  label: '即梦',
  entitlementId: 'e',
  role: 'member',
  canWrite: true,
  canConfigure: false,
  canManageMembers: false,
  projects: [],
}
const actor = createHash('sha256').update('A').digest('hex')
const session = (id: string) => Response.json({ status: 'ok', user: { id } })
const scope = () => Response.json({ status: 'ok', ...detail })

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function withGuard(
  nativeFetch: typeof fetch,
  run: (losses: string[], release: () => void) => Promise<void>,
) {
  const losses: string[] = []
  const browser = Object.assign(new EventTarget(), { location: { origin: 'https://example.test' } })
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  Object.assign(globalThis, { window: browser, document: page })
  const release = accessGuard.installAccessGuard(nativeFetch, actor, detail, (reason) => losses.push(reason))
  try {
    await run(losses, release)
  } finally {
    release()
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'document')
  }
}

const write = () => window.fetch(projects, { method: 'POST' })

test('SH-001 同账号唤醒后并发写共用新核验，过期拒绝不能清除新核验', async () => {
  const old = deferred<Response>()
  const fresh = deferred<Response>()
  const calls: unknown[] = []
  const nativeFetch: typeof fetch = async (url, init) => {
    calls.push(init?.method ?? url)
    if (url === '/api/workbench') return calls.length === 1 ? old.promise : fresh.promise
    return scope()
  }
  await withGuard(nativeFetch, async (losses) => {
    const before = write()
    window.dispatchEvent(new Event('pageshow'))
    window.dispatchEvent(new Event('focus'))
    const first = write()
    old.resolve(new Response(null, { status: 401 }))
    await expect(before).rejects.toMatchObject({ name: 'AbortError' })
    const second = write()
    fresh.resolve(session('A'))
    const responses = await Promise.all([first, second])
    expect(responses.map((response) => response.status)).toEqual([200, 200])
    expect(calls).toEqual(['/api/workbench', '/api/workbench', projects, 'POST', 'POST'])
    expect(losses).toEqual([])
  })
})

test('SH-001 无写入也主动复核，当前失权只通知一次并拦截后续请求', async () => {
  const old = deferred<Response>()
  const checked = deferred<void>()
  const calls: unknown[] = []
  const nativeFetch: typeof fetch = async (url) => {
    calls.push(url)
    if (calls.length === 1) return old.promise
    if (url === '/api/workbench') return session('A')
    checked.resolve()
    return new Response(null, { status: 403 })
  }
  await withGuard(nativeFetch, async (losses) => {
    const before = write()
    window.dispatchEvent(new Event('focus'))
    await checked.promise
    old.resolve(session('A'))
    await expect(before).rejects.toMatchObject({ name: 'AbortError' })
    await expect(write()).rejects.toMatchObject({ name: 'AbortError' })
    window.dispatchEvent(new Event('pageshow'))
    expect(losses).toEqual(['denied'])
    expect(calls).toEqual(['/api/workbench', '/api/workbench', projects])
  })
})

test('SH-001 卸载取消待写和排队的唤醒，迟到的会话成功不再拉权限', async () => {
  const pending = deferred<Response>()
  const calls: unknown[] = []
  const nativeFetch: typeof fetch = async (url) => {
    calls.push(url)
    return pending.promise
  }
  await withGuard(nativeFetch, async (losses, release) => {
    const before = write()
    window.dispatchEvent(new Event('focus'))
    release()
    window.dispatchEvent(new Event('pageshow'))
    pending.resolve(session('A'))
    await expect(before).rejects.toMatchObject({ name: 'AbortError' })
    expect(window.fetch).toBe(nativeFetch)
    expect(losses).toEqual([])
    expect(calls).toEqual(['/api/workbench'])
  })
})

for (const event of ['focus', 'pageshow', 'visibilitychange']) {
  test('SH-001 ' + event + ' 切换账号后旧页不能用未完成的权限核验写入', async () => {
    let user = 'A'
    const started = deferred<void>()
    const pending = deferred<Response>()
    const calls: string[] = []
    const nativeFetch: typeof fetch = async (url, init) => {
      calls.push((init?.method ?? 'GET') + ' ' + user)
      if (url === '/api/workbench') return session(user)
      if (init?.method === 'POST') return Response.json({ status: 'ok' })
      started.resolve()
      return pending.promise
    }
    await withGuard(nativeFetch, async (losses) => {
      const before = write()
      await started.promise
      user = 'B'
      const target = event === 'visibilitychange' ? document : window
      target.dispatchEvent(new Event(event))
      const after = write()
      pending.resolve(scope())
      const results = await Promise.allSettled([before, after])
      expect(calls).toEqual(['GET A', 'GET A', 'GET B'])
      for (const result of results)
        expect(result).toMatchObject({ status: 'rejected', reason: { name: 'AbortError' } })
      expect(losses).toEqual(['changed'])
    })
  })
}
