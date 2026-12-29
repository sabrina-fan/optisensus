import { recordWorkbenchReview, consumeWorkbenchReview } from '../lib/workbench-review.ts'
import { expect, test } from '@playwright/test'
import { jmPresetClient } from '../app/workbench/[workbench]/projects/[projectId]/narration/jm-preset-requests.ts'
import { bundleClient } from '../lib/bundles.ts'
import { bindNarrationAccess, narrationAccess, withNarrationAccess } from '../lib/narration-access.ts'
import { narrationProjectPath } from '../lib/narration-client.ts'
import { sha256HexOf } from '../lib/upload-stream.ts'

const base = '/api/workbench/workspaces/space/workbenches/jm/bundles'
const id = 'bnd_' + 'a'.repeat(36)
const tasks = narrationProjectPath('space', 'B') + '/tasks'
const actor = '/api/workbench'
const b = jmPresetClient('space', 'B')

async function mounted(
  run: (events: string[], replace: () => void) => Promise<void>,
  respond: (path: string) => Response | Promise<Response>,
) {
  const events: string[] = []
  const original = globalThis.fetch
  function mount(project: string, label = project) {
    const fingerprint = sha256HexOf(new TextEncoder().encode(label))
    return bindNarrationAccess(
      narrationProjectPath('space', project),
      narrationAccess(fingerprint, (reason) => events.push(label + ':' + reason)),
    )
  }
  const releaseA = mount('A')
  let releaseB = mount('B')
  globalThis.fetch = async (url, options) => {
    expect(options?.credentials).toBe('same-origin')
    const path = url instanceof Request ? url.url : String(url)
    events.push((options?.method ?? 'GET') + ' ' + path)
    return respond(path)
  }
  try {
    await run(events, () => {
      const old = releaseB
      releaseB = mount('B', 'other')
      old()
    })
  } finally {
    globalThis.fetch = original
    releaseB()
    releaseA()
  }
}

test('同空间 B 撤权只核验并关闭 B，未绑定项目不请求', async () => {
  await mounted(
    async (events) => {
      await expect(b.run((r) => r.detail(id))).rejects.toThrow('会话已结束')
      await expect(b.run((r) => r.list())).rejects.toThrow('会话已结束')
      await expect(jmPresetClient('space', 'missing').run((r) => r.list())).rejects.toThrow('会话已结束')
      expect(events).toEqual(['GET ' + base + '/' + id, 'GET ' + tasks, 'B:denied'])
    },
    () => new Response(null, { status: 403 }),
  )
})

test('通用资料保留只读、拒绝与校验，不联动任何制作台', async () => {
  await mounted(
    async (events) => {
      const generic = bundleClient('space', 'jm')
      expect(await generic.list()).toEqual({ items: [], canWrite: false })
      await expect(generic.detail(id)).rejects.toMatchObject({ status: 403 })
      await expect(generic.detail('../bad')).rejects.toThrow('资料信息不完整')
      expect(events).toEqual(['GET ' + base, 'GET ' + base + '/' + id])
    },
    (path) =>
      path === base ? Response.json({ items: [], canWrite: false }) : new Response(null, { status: 403 }),
  )
})

function denyItem(path: string) {
  if (path === base) return Response.json({ items: [], canWrite: true })
  if (path === tasks) return Response.json({ status: 'ok', tasks: [] })
  if (path === actor) return Response.json({ user: { id: 'B' } })
  return new Response(null, { status: 403 })
}

test('B 并发单项拒绝只复核一次，保留合法会话', async () => {
  await mounted(async (events) => {
    const results = await Promise.allSettled(
      [id, 'bnd_' + 'b'.repeat(36)].map((key) => b.run((r) => r.detail(key))),
    )
    for (const result of results)
      expect(result).toMatchObject({ status: 'rejected', reason: { status: 403 } })
    expect(events).toEqual([
      'GET ' + base + '/' + id,
      'GET ' + base + '/bnd_' + 'b'.repeat(36),
      'GET ' + tasks,
      'GET ' + actor,
    ])
  }, denyItem)
})

test('同项目换号后迟到的列表与拒绝不复核、不留存、不清新会话', async () => {
  for (const status of [200, 401, 403]) {
    let deliver!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => {
      deliver = resolve
    })
    await mounted(
      async (events, replace) => {
        const result = b.run(async (r) => {
          await r.list()
          await r.copy(id)
        })
        replace()
        deliver(Response.json({ items: [], canWrite: true }, { status }))
        await expect(result).rejects.toThrow()
        await expect(b.run((r) => r.verify())).resolves.toBeUndefined()
        expect(events).toEqual(['GET ' + base, 'GET ' + tasks, 'GET ' + actor])
      },
      (path) => (path === base ? pending : Response.json({ status: 'ok', tasks: [], user: { id: 'other' } })),
    )
  }
})

test('同项目首屏图库、任务及回收站只查两次账号，后续刷新独立复核', async () => {
  await mounted(
    async (events) => {
      const read = (path: string) => withNarrationAccess(path, 'GET', async () => path)
      await Promise.all([b.run((r) => r.list()), read(tasks), read(tasks + '/trash')])
      expect(events.filter((e) => e === 'GET ' + actor)).toHaveLength(2)
      await read(tasks)
      expect(events.filter((e) => e === 'GET ' + actor)).toHaveLength(3)
    },
    (path) =>
      path === base ? Response.json({ items: [], canWrite: false }) : Response.json({ user: { id: 'B' } }),
  )
})

test('回收站较晚返回时先等齐再核验，换号不得交付任一列表', async () => {
  await mounted(
    async (events) => {
      let release!: () => void
      const slow = new Promise<void>((resolve) => {
        release = resolve
      })
      const fast = withNarrationAccess(tasks, 'GET', async () => '旧任务')
      const trash = withNarrationAccess(tasks + '/trash', 'GET', () => slow)
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(events).toEqual([])
      release()
      const results = await Promise.allSettled([fast, trash])
      expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected'])
      expect(events).toEqual(['GET ' + actor, 'B:changed'])
    },
    () => Response.json({ user: { id: 'other' } }),
  )
})

test('独立入口目录单项拒绝只复核一次发起项目与账号', async () => {
  await mounted(async (events) => {
    await expect(b.run((batch) => batch.directory(() => batch.detail(id)))).rejects.toMatchObject({
      status: 403,
    })
    expect(events).toEqual(['GET ' + base, 'GET ' + base + '/' + id, 'GET ' + tasks, 'GET ' + actor])
  }, denyItem)
})

test('复核只认一次原响应和精确账号、工作台、空间、项目，失效后重新请求', async () => {
  const scope = { actor: 'user', workbench: 'jm' as const, workspaceId: 'space', projectId: 'B' }
  const detail = { workbench: scope.workbench, workspace: { id: 'space' }, projects: [{ id: 'B' }] }
  let active = true
  function reviewed() {
    const response = new Response(null, { status: 403, headers: { 'X-Reviewed': 'true' } })
    recordWorkbenchReview(response, { actor: 'user', detail, current: () => active })
    return response
  }
  const response = reviewed()
  expect(consumeWorkbenchReview(response.clone(), scope)).toBe(false)
  expect(consumeWorkbenchReview(response, scope)).toBe(true)
  expect(consumeWorkbenchReview(response, scope)).toBe(false)
  for (const mismatch of [
    { actor: 'other' },
    { workbench: 'ic' as const },
    { workspaceId: 'other' },
    { projectId: 'A' },
  ]) {
    expect(consumeWorkbenchReview(reviewed(), { ...scope, ...mismatch })).toBe(false)
  }
  const expired = reviewed()
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  expect(consumeWorkbenchReview(expired, scope)).toBe(false)
  const stopped = reviewed()
  active = false
  expect(consumeWorkbenchReview(stopped, scope)).toBe(false)
})

test('目录换号后即使元数据暂时失败也不能保留旧账号', async () => {
  await mounted(
    async (events) => {
      await expect(b.run((batch) => batch.directory(() => batch.detail(id)))).rejects.toThrow('会话已结束')
      expect(events).toEqual(['GET ' + base, 'GET ' + base + '/' + id, 'GET ' + actor, 'B:changed'])
    },
    (path) => {
      if (path === base) return Response.json({ items: [], canWrite: true })
      if (path === actor) return Response.json({ user: { id: 'other' } })
      return new Response(null, { status: 503 })
    },
  )
})
