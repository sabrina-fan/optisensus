import { expect, test } from '@playwright/test'
import { form, narration } from '../lib/business-api/jm.ts'
import { buildEditorHandlers } from '../app/workbench/[workbench]/projects/[projectId]/narration/narration-editor-actions.ts'
import { materialServer } from './business-material-fixtures.mts'

const originalFetch = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = originalFetch
})

test('JM-002 两个页面套用素材，旧页面提示刷新且不覆盖先提交的选择', async () => {
  const server = materialServer()
  const first = narration.createNarrationApi('w', 'p')
  const second = narration.createNarrationApi('w', 'p')
  const [a, b] = await Promise.all([first.task('t'), second.task('t')])
  await expect(first.apply(a, 'A')).resolves.toMatchObject({ version: 8, libraryId: 'A' })
  await expect(second.apply(b, 'B')).rejects.toMatchObject({
    status: 409,
    code: 'JM_TASK_CONFLICT',
    message: expect.stringContaining('刷新'),
  })
  expect(server.writes).toEqual([
    { libraryId: 'A', expectedVersion: 7 },
    { libraryId: 'B', expectedVersion: 7 },
  ])
  expect(server.task).toMatchObject({ libraryId: 'A', version: 8 })
  expect(b).toMatchObject({ libraryId: 'initial', version: 7 })
})

test('JM-002 编辑器套用并测量遇到冲突，保留原任务和未保存选择，停止测量', async () => {
  const server = materialServer()
  const api = narration.createNarrationApi('w', 'p')
  const currentTask = await api.task('t')
  const draft = { ...form.formFromTask(currentTask, []), libraryId: 'B' }
  await api.apply(await api.task('t'), 'A')
  let finish!: () => void
  const finished = new Promise<void>((resolve) => {
    finish = resolve
  })
  const notices: unknown[] = []
  const changes: unknown[] = []
  const context = {
    workspaceId: 'w',
    projectId: 'p',
    canWrite: true,
    currentTask,
    form: draft,
    models: [],
    segmentation: { segmentDrafts: [] },
    authoring: { begin: () => ({}), isActive: () => true, finish: () => true },
    setFormError: () => undefined,
    setNotice: (value: unknown) => notices.push(value),
    setCurrentTask: (value: unknown) => changes.push(value),
    setForm: (value: unknown) => changes.push(value),
    reloadTasks: async () => undefined,
    setBusy: (busy: boolean) => {
      if (!busy) finish()
    },
  }
  type Args = Parameters<typeof buildEditorHandlers>
  buildEditorHandlers(context as unknown as Args[0], {} as Args[1]).applyLibrary(true)
  await finished
  expect(server.unexpected).toEqual([])
  expect(server.writes).toEqual([
    { libraryId: 'A', expectedVersion: 7 },
    { libraryId: 'B', expectedVersion: 7 },
  ])
  expect(notices.at(-1)).toMatchObject({ tone: 'error', text: expect.stringContaining('刷新') })
  expect(changes).toEqual([])
  expect(draft.libraryId).toBe('B')
  expect(server.task.libraryId).toBe('A')
})

test('JM-002 展示版本缺失或非法时禁止发请求', async () => {
  const api = narration.createNarrationApi('w', 'p')
  materialServer()
  const task = await api.task('t')
  const requests: unknown[] = []
  globalThis.fetch = async (url) => {
    requests.push(url)
    return new Response(null, { status: 400 })
  }
  for (const version of [undefined, null, '7', false, 0, -1, 1.5, NaN, Infinity, 2 ** 53]) {
    await expect(api.apply({ ...task, version: version as number }, 'B')).rejects.toThrow(/刷新/u)
  }
  expect(requests).toEqual([])
})

test('JM-002 服务端拒绝版本参数时不降级重试', async () => {
  const api = narration.createNarrationApi('w', 'p')
  materialServer()
  const task = await api.task('t')
  const writes: unknown[] = []
  globalThis.fetch = async (_url, init) => {
    if (typeof init?.body !== 'string') throw new Error('缺少素材请求正文')
    writes.push(JSON.parse(init.body))
    return Response.json({ code: 'BAD_REQUEST', message: '参数错误' }, { status: 400 })
  }
  await expect(api.apply(task, 'A')).rejects.toMatchObject({ status: 400, code: 'BAD_REQUEST' })
  expect(writes).toEqual([{ libraryId: 'A', expectedVersion: 7 }])
})
