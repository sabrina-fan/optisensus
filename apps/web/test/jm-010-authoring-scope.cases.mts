import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { JmGenerationView } from '../lib/jm-generation-types.ts'
import {
  AuthoringScope,
  runAuthoringTask,
} from '../app/workbench/[workbench]/projects/[projectId]/narration/authoring-scope.ts'
import {
  runSubmit,
  type GenerationActionDeps,
} from '../app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-actions.ts'
import type { NarrationGenerationNotice } from '../app/workbench/[workbench]/projects/[projectId]/narration/narration-generation-notice.ts'
import { generationOf, generationResponse, requestBodyOf } from './support/jm-010-generation-fixtures.mts'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((resolveValue, rejectValue) => {
    resolve = resolveValue
    reject = rejectValue
  })
  return { promise, resolve, reject }
}

function generationActionDeps(scope: AuthoringScope, keys = new Map<string, string>()) {
  const notices: NarrationGenerationNotice[] = []
  const actions: Array<string | null> = []
  const views: JmGenerationView[] = []
  const completionWaiters: Array<() => void> = []
  let active = false
  let reloads = 0
  const deps: GenerationActionDeps = {
    cny: false,
    options: {
      workspaceId: 'ws_test',
      projectId: 'prj_test',
      currentTask: null,
      canWrite: true,
      busy: false,
      onChanged: () => undefined,
    },
    dataState: {
      data: generationOf(),
      setData: (view) => views.push(view),
      reload: () => {
        reloads += 1
      },
    },
    taskId: 'jmt_one',
    scope,
    keys,
    action: null,
    stopReason: '',
    setNotice: (notice) => {
      if (notice !== null) notices.push(notice)
    },
    setAction: (action) => {
      actions.push(action)
      if (action !== null) active = true
      else if (active) {
        active = false
        completionWaiters.shift()?.()
      }
    },
    setStopReason: () => undefined,
    setRemakePreview: () => undefined,
  }
  return {
    deps,
    keys,
    notices,
    actions,
    views,
    reloads: () => reloads,
    nextDone: () =>
      new Promise<void>((resolve) => {
        completionWaiters.push(resolve)
      }),
  }
}

async function settleAsync(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 10))
}

test('JM-010 作者作用域拒绝同键和外键连点并作废旧任务与轮次', () => {
  const scope = new AuthoringScope({
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: 'jmt_one',
    roundKey: 'r1',
  })
  const first = scope.begin('submit', true)
  assert.ok(first)
  assert.equal(scope.begin('submit', true), null)
  assert.equal(scope.begin('another-action', true), null)
  scope.sync({ workspaceId: 'ws_test', projectId: 'prj_test', taskId: 'jmt_two', roundKey: 'r1' })
  assert.equal(scope.isActive(first), false)
  scope.sync({ workspaceId: 'ws_test', projectId: 'prj_test', taskId: 'jmt_one', roundKey: 'r1' })
  assert.equal(scope.isActive(first), false, '切回原任务也不能复活旧租约')
  const sameTask = scope.begin('submit', true)
  assert.ok(sameTask)
  scope.sync({ workspaceId: 'ws_test', projectId: 'prj_test', taskId: 'jmt_one', roundKey: 'r2' })
  assert.equal(scope.isActive(sameTask), false, '同一任务重开新一轮必须作废旧轮次请求')
})

test('JM-010 作者作用域拒绝工作区、项目与操作者切换并禁止复活旧租约', () => {
  const baseTarget = {
    actor: 'member-one',
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: 'jmt_one',
    roundKey: 'r1',
  }
  for (const [label, changed] of [
    ['工作区', { workspaceId: 'ws_other' }],
    ['项目', { projectId: 'prj_other' }],
    ['操作者', { actor: 'member-two' }],
  ] as const) {
    const targetScope = new AuthoringScope(baseTarget)
    const lease = targetScope.begin('save', true)
    assert.ok(lease)
    targetScope.sync({ ...baseTarget, ...changed })
    assert.equal(targetScope.isActive(lease), false, `${label}切换必须作废旧租约`)
    targetScope.sync(baseTarget)
    assert.equal(targetScope.isActive(lease), false, `切回原${label}也不能复活旧租约`)
  }
})

test('JM-010 作者作用域支持动作自身迁移任务身份且不误作废当前租约', () => {
  const transitionScope = new AuthoringScope({
    actor: 'member-one',
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: null,
    roundKey: null,
  })
  const previewLease = transitionScope.begin('preview')
  const saveLease = transitionScope.begin('save')
  assert.ok(previewLease)
  assert.ok(saveLease)
  assert.equal(
    transitionScope.transitionTask(saveLease, { id: 'jmt_created', version: 1, round_key: 'round-one' }),
    true,
  )
  assert.equal(transitionScope.isActive(saveLease), true, '动作自身创建任务后当前租约仍需收尾')
  assert.equal(transitionScope.isActive(previewLease), false, '目标迁移必须作废其他旧租约')
  assert.deepEqual(transitionScope.capture(), {
    actor: 'member-one',
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: 'jmt_created',
    taskVersion: 1,
    roundKey: 'round-one',
    epoch: transitionScope.capture().epoch,
  })
  transitionScope.sync({
    actor: 'member-one',
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: 'jmt_created',
    taskVersion: 1,
    roundKey: 'round-one',
  })
  assert.equal(transitionScope.isActive(saveLease), true, '状态同步到已迁移目标不得再次作废租约')
  transitionScope.sync({
    actor: 'member-one',
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: 'jmt_other',
    taskVersion: 1,
    roundKey: 'round-one',
  })
  assert.equal(transitionScope.isActive(saveLease), false, '外部切到其他任务仍须作废迁移后的租约')
})

test('JM-010 作者动作独占执行并拒绝同作用域重复提交', async () => {
  const taskScope = new AuthoringScope({
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: 'jmt_one',
    roundKey: 'r1',
  })
  const gate = deferred<number>()
  const events: string[] = []
  const running = runAuthoringTask({
    scope: taskScope,
    key: 'save',
    exclusive: true,
    start: () => {
      events.push('start')
    },
    work: () => gate.promise,
    success: (value) => {
      events.push(`success:${value}`)
    },
    failure: () => {
      events.push('failure')
    },
    finish: () => {
      events.push('finish')
    },
  })
  const duplicate = await runAuthoringTask({
    scope: taskScope,
    key: 'other',
    exclusive: true,
    start: () => {
      events.push('duplicate-start')
    },
    work: async () => 0,
  })
  assert.equal(duplicate, undefined)
  assert.deepEqual(events, ['start'])
  gate.resolve(7)
  assert.equal(await running, 7)
  assert.deepEqual(events, ['start', 'success:7', 'finish'])
})

test('JM-010 作者动作在作用域失效后跳过成功与失败回执', async () => {
  const staleScope = new AuthoringScope({
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: 'jmt_one',
    roundKey: 'r1',
  })
  const staleGate = deferred<number>()
  const staleEvents: string[] = []
  const stale = runAuthoringTask({
    scope: staleScope,
    key: 'save',
    exclusive: true,
    start: () => {
      staleEvents.push('start')
    },
    work: () => staleGate.promise,
    success: () => {
      staleEvents.push('success')
    },
    failure: () => {
      staleEvents.push('failure')
    },
    finish: () => {
      staleEvents.push('finish')
    },
  })
  staleScope.sync({ workspaceId: 'ws_test', projectId: 'prj_test', taskId: 'jmt_one', roundKey: 'r2' })
  staleGate.resolve(9)
  assert.equal(await stale, 9)
  assert.deepEqual(staleEvents, ['start'])
})

test('JM-010 生成提交同步连点只发一次请求，旧任务迟到回执不写入', async (t) => {
  const calls: Record<string, unknown>[] = []
  const lateCalls: Record<string, unknown>[] = []
  const gate = deferred<Response>()
  const lateGate = deferred<Response>()
  let late = false
  t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
    if (late) {
      lateCalls.push(requestBodyOf(args))
      return lateGate.promise
    }
    calls.push(requestBodyOf(args))
    return gate.promise
  })
  const scope = new AuthoringScope({
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: 'jmt_one',
    roundKey: 'r1',
  })
  const state = generationActionDeps(scope)
  const finished = state.nextDone()
  runSubmit(state.deps, 'generate', 1)
  runSubmit(state.deps, 'generate', 1)
  assert.equal(calls.length, 1, '同一次生成提交在 React 状态提交前连续触发时必须只发 1 次请求')
  gate.resolve(generationResponse(String(calls[0]?.idempotencyKey)))
  await finished
  assert.equal(state.views.length, 1)
  assert.equal(state.notices.length, 1)
  assert.equal(state.keys.size, 0)
  late = true
  const lateScope = new AuthoringScope({
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: 'jmt_one',
    roundKey: 'r1',
  })
  const lateState = generationActionDeps(lateScope)
  runSubmit(lateState.deps, 'generate', 1)
  assert.equal(lateCalls.length, 1)
  lateScope.sync({ workspaceId: 'ws_test', projectId: 'prj_test', taskId: 'jmt_two', roundKey: 'r1' })
  lateGate.resolve(generationResponse(String(lateCalls[0]?.idempotencyKey)))
  await settleAsync()
  assert.equal(lateState.views.length, 0)
  assert.equal(lateState.notices.length, 0)
  assert.equal(lateState.reloads(), 0)
  assert.deepEqual(lateState.actions, ['generate-1'])
})

test('JM-010 网络失败保留同任务幂等键重试，固定失败后释放', async (t) => {
  const calls: Record<string, unknown>[] = []
  let mode: 'offline' | 'ok' | 'denied' = 'offline'
  t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
    const body = requestBodyOf(args)
    calls.push(body)
    if (mode === 'offline') throw new TypeError('网络中断')
    if (mode === 'denied') {
      return Response.json({ code: 'JM_TASK_CONFLICT', message: '版本已变化' }, { status: 409 })
    }
    return generationResponse(String(body.idempotencyKey))
  })
  const scope = new AuthoringScope({
    workspaceId: 'ws_test',
    projectId: 'prj_test',
    taskId: 'jmt_one',
    roundKey: 'r1',
  })
  const state = generationActionDeps(scope)
  const failed = state.nextDone()
  runSubmit(state.deps, 'generate', 1)
  await failed
  assert.equal(state.keys.size, 1)
  assert.equal(state.notices.at(-1)?.tone, 'error')
  mode = 'ok'
  const retried = state.nextDone()
  runSubmit(state.deps, 'generate', 1)
  await retried
  assert.equal(calls.length, 2)
  assert.equal(calls[0]?.idempotencyKey, calls[1]?.idempotencyKey)
  assert.equal(state.keys.size, 0)
  mode = 'denied'
  const deniedState = generationActionDeps(scope)
  const rejected = deniedState.nextDone()
  runSubmit(deniedState.deps, 'generate', 1)
  await rejected
  assert.equal(deniedState.keys.size, 0, '固定业务失败不得继续复用旧幂等键')
  const firstDeniedKey = calls.at(-1)?.idempotencyKey
  mode = 'ok'
  const recovered = deniedState.nextDone()
  runSubmit(deniedState.deps, 'generate', 1)
  await recovered
  assert.notEqual(calls.at(-1)?.idempotencyKey, firstDeniedKey)
})
