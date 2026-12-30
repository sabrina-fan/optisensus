import { expect, test } from '@playwright/test'
import { AuthoringScope } from '../app/workbench/[workbench]/projects/[projectId]/narration/authoring-scope.ts'
import { saveAction } from '../app/workbench/[workbench]/projects/[projectId]/narration/save-narration.ts'
import { narration, form, save, tasks } from '../lib/business-api/jm.ts'
import { sha256HexOf } from '../lib/upload-stream.ts'
import { taskFixture } from './support/jm-007-tour-model-fixtures.mts'
import type { JmTask } from '../lib/narration-types.ts'

const projectId = 'project-1'
const workspaceId = 'space'
const input = { ...form.emptyNarrationForm(), name: '同名任务', script: '独立合成文案' }
const original = globalThis.fetch
const fingerprint = (name: string) => sha256HexOf(new TextEncoder().encode(name))
const api = () => narration.createNarrationApi(workspaceId, projectId)
const open = (actor = 'alice') =>
  narration.openNarrationSession(workspaceId, projectId, fingerprint(actor), () => {})

test.afterEach(() => {
  globalThis.fetch = original
  sessionStorage.clear()
})

type Body = { idempotencyKey?: string; expectedVersion?: number; script: string; kind: string }
type Reply = 'ok' | 'wrong' | 'denied' | 'conflict' | 'lost' | 'broken'
type ServiceState = {
  actor: string
  reply: Reply
  version: number
  requests: Body[]
  created: Map<string, string>
  reads: number
}

function taskFor(url: string, state: ServiceState) {
  return {
    ...taskFixture(),
    projectId: state.reply === 'wrong' ? 'wrong' : url.split('/projects/')[1]?.split('/')[0],
    kind: 'narration',
    tour_settings: null,
    version: state.version,
    script: '服务端新版',
  }
}

function requestBody(init: RequestInit | undefined) {
  if (typeof init?.body !== 'string') throw new Error('预期 JSON 请求体')
  return JSON.parse(init.body) as Body
}

function creationResponse(body: Body, state: ServiceState, task: ReturnType<typeof taskFor>) {
  if (state.reply === 'denied')
    return Response.json({ code: 'PROJECT_FORBIDDEN', message: '无权访问' }, { status: 403 })
  if (state.reply === 'conflict')
    return Response.json({ code: 'JM_TASK_CONFLICT', message: '已删除' }, { status: 409 })
  const key = body.idempotencyKey ?? 'missing-' + state.requests.length
  state.created.set(key, body.script)
  if (state.reply === 'lost') throw new TypeError('断回执')
  if (state.reply === 'broken') return Response.json({ status: 'ok', task: {} }, { status: 201 })
  return Response.json({ status: 'ok', task: body.kind === 'tour' ? taskFixture() : task }, { status: 201 })
}

function service() {
  const requests: Body[] = []
  const created = new Map<string, string>()
  const state: ServiceState = { actor: 'alice', reply: 'ok', version: 1, requests, created, reads: 0 }
  globalThis.fetch = async (url, init) => {
    if (url === '/api/workbench') return Response.json({ user: { id: state.actor } })
    if (typeof url !== 'string') throw new Error('预期同源相对路径')
    const task = taskFor(url, state)
    if (init?.method === 'GET') {
      state.reads++
      return Response.json({ status: 'ok', task })
    }
    const body = requestBody(init)
    requests.push(body)
    if (init?.method === 'PUT') return Response.json({ status: 'ok', task })
    expect(url).toMatch(/\/jm\/tasks$/u)
    return creationResponse(body, state, task)
  }
  return state
}

test('响应中项目不符时不接收，核对仍用原键', async () => {
  const state = service()
  const session = open()
  try {
    state.reply = 'wrong'
    await expect(api().save(null, input, [])).rejects.toMatchObject({ code: 'NARRATION_RESPONSE_INVALID' })
    state.reply = 'ok'
    await expect(api().save(null, input, [])).resolves.toMatchObject({ projectId })
    expect(state.created.size).toBe(1)
  } finally {
    session.release()
  }
})

test('JM-001 HTML 断回执、损坏回执后重开，编辑器同键取回最新任务，回读与更新不重复新建', async () => {
  const state = service()
  let session = open()
  try {
    state.reply = 'lost'
    await expect(api().save(null, input, [])).rejects.toMatchObject({ status: 0 })
    expect(state.requests).toHaveLength(1)
    state.reply = 'broken'
    await expect(api().save(null, { ...input }, [])).rejects.toMatchObject({
      code: 'NARRATION_RESPONSE_INVALID',
    })
    session.release()
    session = open()
    state.reply = 'ok'
    state.version = 4
    const published: JmTask[] = []
    const context = {
      actor: fingerprint('alice'),
      projectId,
      workspaceId,
      canWrite: true,
      busy: false,
      form: input,
      currentTask: null,
      models: [],
      promptsState: { shootingMode: 'tripod', wardrobe: '' },
      draft: { hasDraft: () => false, afterExplicitSave: async () => {} },
      authoring: new AuthoringScope({ workspaceId, projectId, actor: fingerprint('alice') }),
      setFormError() {},
      setNotice() {},
      setBusy() {},
      setForm() {},
      setCurrentTask(task: JmTask) {
        published.push(task)
      },
      reloadTasks: async () => {},
    } as unknown as Parameters<typeof saveAction>[0]
    await saveAction(context, {} as Parameters<typeof saveAction>[1])
    expect(published).toMatchObject([{ version: 4, script: '服务端新版' }])
    expect(state.requests).toHaveLength(3)
    expect(state.created.size).toBe(1)
    expect(state.requests[0]?.idempotencyKey).toMatch(/^[A-Za-z0-9_-]{16,96}$/u)
    const saved = await api().task('jm-task-1')
    expect(saved.version).toBe(4)
    await api().save(saved, { ...input, script: '再次编辑' }, [])
    expect(state.requests[3]).toMatchObject({ expectedVersion: 4, script: '再次编辑' })
    expect(state.requests[3]).not.toHaveProperty('idempotencyKey')
    expect(state.reads).toBe(1)
  } finally {
    session.release()
  }
})

test('同一创建意图跨空间和项目隔离，释放后不交付在途回执也不自动重发', async () => {
  const state = service()
  let finish!: () => void
  const held = new Promise<void>((resolve) => {
    finish = resolve
  })
  let sent!: () => void
  const started = new Promise<void>((resolve) => {
    sent = resolve
  })
  const respond = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const response = await respond(url, init)
    if (init?.method === 'POST') {
      sent()
      await held
    }
    return response
  }
  const first = open()
  const pending = api().save(null, input, [], '同一次')
  await started
  first.release()
  finish()
  await expect(pending).rejects.toThrow()
  expect(state.requests).toHaveLength(1)
  for (const [space, project] of [
    ['space', projectId],
    ['space', 'other'],
    ['second', projectId],
  ] as const) {
    const session = narration.openNarrationSession(space, project, fingerprint('alice'), () => {})
    try {
      await narration.createNarrationApi(space, project).save(null, input, [], '同一次')
    } finally {
      session.release()
    }
  }
  expect(state.requests[1]?.idempotencyKey).toBe(state.requests[0]?.idempotencyKey)
  expect(state.created.size).toBe(3)
})

test('JM-007 同稿并发只创建一次，带看设置、着装、另建和同名异稿各自独立', async () => {
  const state = service()
  const session = open()
  const tour = { ...input, kind: 'tour' as const }
  try {
    const prepared = save.prepareNarrationSave({ workspaceId, projectId }, null, tour, [])
    if (!prepared.ok || prepared.value.task) throw new Error('未生成新建请求')
    const results = await Promise.allSettled([prepared.value.save(), api().save(null, tour, [])])
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected'])
    expect(state.requests).toHaveLength(1)
    await api().save(null, { ...tour, tourSettings: { ...tour.tourSettings, notes: '独立路线' } }, [])
    expect(state.requests[1]).toMatchObject({ tour_settings: { notes: '独立路线' } })
    await api().save(null, { ...tour, script: '另一稿' }, [])
    await api().save(null, input, [])
    await api().save(null, tour, [], '独立新建')
    const changed = save.prepareNarrationSave({ workspaceId, projectId }, null, tour, [], {
      appearance: { wardrobe: '白衬衫' },
    })
    if (!changed.ok || changed.value.task) throw new Error('未生成新建请求')
    await changed.value.save()
    expect(state.created.size).toBe(6)
    expect(state.requests[5]).toMatchObject({ wardrobe: '白衬衫', kind: 'tour' })
    expect(JSON.stringify(sessionStorage)).not.toMatch(/独立合成文案|同名任务|白衬衫|alice|project-1/u)
  } finally {
    session.release()
  }
})

test('撤权和切号阻断旧稿，原账号重开同键冲突后不换单', async () => {
  const state = service()
  let session = open()
  try {
    const prepared = save.prepareNarrationSave({ workspaceId, projectId }, null, input, [])
    if (!prepared.ok || prepared.value.task) throw new Error('未生成新建请求')
    state.reply = 'lost'
    await expect(prepared.value.save()).rejects.toThrow()
    state.reply = 'denied'
    await expect(api().save(null, input, [])).rejects.toThrow()
    await expect(api().save(null, input, [])).rejects.toThrow()
    expect(state.requests).toHaveLength(2)
    state.actor = 'bob'
    session = open('bob')
    state.reply = 'ok'
    await expect(prepared.value.save()).rejects.toThrow()
    await api().save(null, input, [])
    expect(state.requests[2]?.idempotencyKey).not.toBe(state.requests[0]?.idempotencyKey)
    state.actor = 'alice'
    session = open()
    state.reply = 'conflict'
    for (let i = 0; i < 2; i++) {
      await expect(api().save(null, input, [])).rejects.toMatchObject({
        status: 409,
        code: 'JM_TASK_CONFLICT',
      })
    }
    expect(state.requests).toHaveLength(5)
    for (const index of [1, 3, 4])
      expect(state.requests[index]?.idempotencyKey).toBe(state.requests[0]?.idempotencyKey)
  } finally {
    session.release()
  }
})

test('旧创建无键，PUT 即使收到透传键也必须剥离', async () => {
  const state = service()
  const built = form.buildNarrationPayload(input, undefined)
  if (!built.ok) throw new Error(built.message)
  const created = await tasks.createNarrationTask(workspaceId, projectId, {
    ...built.value,
    kind: 'narration',
  })
  const update = { ...built.value, expectedVersion: created.version, idempotencyKey: 'should_not_leak_123' }
  await tasks.updateNarrationTask(workspaceId, projectId, created.id, update)
  expect(state.requests).toHaveLength(2)
  for (const body of state.requests) expect(body).not.toHaveProperty('idempotencyKey')
})

test('编辑器明确另建同稿才更换意图，换号的旧编辑器不能提交', async () => {
  const state = service()
  const session = open()
  try {
    const originalScope = { workspaceId, projectId, actor: fingerprint('alice') }
    const pending = save.prepareNarrationSave(originalScope, null, input, [])
    if (!pending.ok || pending.value.task) throw new Error('未生成新建请求')
    state.reply = 'lost'
    await expect(pending.value.save()).rejects.toThrow()
    const { startTaskCreation } = await import('../lib/narration-create-intent.ts')
    startTaskCreation(originalScope, 'narration')
    state.reply = 'ok'
    await expect(pending.value.save()).rejects.toThrow()
    expect(state.requests).toHaveLength(1)
    await api().save(null, input, [])
    expect(state.created.size).toBe(2)
    const stale = save.prepareNarrationSave({ ...originalScope, actor: fingerprint('bob') }, null, input, [])
    if (!stale.ok || stale.value.task) throw new Error('未生成新建请求')
    await expect(stale.value.save()).rejects.toThrow()
    expect(state.requests).toHaveLength(2)
  } finally {
    session.release()
  }
})
