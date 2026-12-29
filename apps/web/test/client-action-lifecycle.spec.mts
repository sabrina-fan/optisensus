import { expect, test } from '@playwright/test'
import { ClientActionFailure, ClientActionLifecycle } from '../lib/client-action-lifecycle.ts'

function gate() {
  let release = () => {}
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { release: () => release(), promise }
}

test('同一生命周期忙时忽略同步重复动作', async () => {
  const lifecycle = new ClientActionLifecycle<string, 'submit', string>('project-a')
  const pending = gate()
  let calls = 0
  const first = lifecycle.run({
    activity: 'submit',
    execute: async () => {
      calls += 1
      await pending.promise
      return 'done'
    },
    failureOf: () => 'unexpected',
  })
  const second = await lifecycle.run({
    activity: 'submit',
    execute: async () => {
      calls += 1
      return 'duplicate'
    },
    failureOf: () => 'unexpected',
  })

  expect(second).toEqual({ status: 'ignored' })
  expect(calls).toBe(1)
  expect(lifecycle.getSnapshot()).toEqual({ busy: true, activity: 'submit', error: null })
  pending.release()
  await expect(first).resolves.toEqual({ status: 'success' })
  expect(lifecycle.getSnapshot()).toEqual({ busy: false, activity: null, error: null })
})

test('取消和卸载中止旧任务并抑制迟到提交', async () => {
  for (const stop of ['cancel', 'dispose'] as const) {
    const lifecycle = new ClientActionLifecycle<string, 'load', string>('same-scope')
    const pending = gate()
    let committed = 0
    let aborted = false
    const running = lifecycle.run({
      activity: 'load',
      execute: async (signal) => {
        signal.addEventListener('abort', () => {
          aborted = true
        })
        await pending.promise
        return 'late'
      },
      onSuccess: () => {
        committed += 1
      },
      failureOf: () => 'unexpected',
    })

    lifecycle[stop]()
    expect(aborted).toBe(true)
    expect(lifecycle.getSnapshot()).toEqual({ busy: false, activity: null, error: null })
    await expect(running).resolves.toEqual({ status: 'stale' })
    pending.release()
    expect(committed).toBe(0)
  }
})

test('作用域切换后旧回执不能覆盖新作用域结果', async () => {
  const lifecycle = new ClientActionLifecycle<string, 'load', string>('project-a')
  const oldRequest = gate()
  let oldCommitted = 0
  const old = lifecycle.run({
    activity: 'load',
    execute: async () => {
      await oldRequest.promise
      return 'old'
    },
    onSuccess: () => {
      oldCommitted += 1
    },
    failureOf: () => 'unexpected',
  })

  lifecycle.setScope('project-b')
  expect(lifecycle.getSnapshot().busy).toBe(false)
  await expect(
    lifecycle.run({
      activity: 'load',
      execute: async () => 'new',
      onSuccess: () => {
        oldCommitted += 10
      },
      failureOf: () => 'unexpected',
    }),
  ).resolves.toEqual({ status: 'success' })
  oldRequest.release()
  await expect(old).resolves.toEqual({ status: 'stale' })
  expect(oldCommitted).toBe(10)
})

test('后发覆盖动作完成后，先前的迟到回执不能覆盖它', async () => {
  const lifecycle = new ClientActionLifecycle<string, 'load', string>('same-scope')
  const firstGate = gate()
  const order: string[] = []
  const first = lifecycle.restart({
    activity: 'load',
    execute: async () => {
      await firstGate.promise
      return 'first'
    },
    onSuccess: (value) => {
      order.push(value)
    },
    failureOf: () => 'unexpected',
  })
  const second = lifecycle.restart({
    activity: 'load',
    execute: async () => 'second',
    onSuccess: (value) => {
      order.push(value)
    },
    failureOf: () => 'unexpected',
  })

  await expect(second).resolves.toEqual({ status: 'success' })
  firstGate.release()
  await expect(first).resolves.toEqual({ status: 'stale' })
  expect(order).toEqual(['second'])
  expect(lifecycle.getSnapshot()).toEqual({ busy: false, activity: null, error: null })
})

test('服务异常进入错误状态，重试开始时清错并可成功恢复', async () => {
  const lifecycle = new ClientActionLifecycle<string, 'save', string>('same-scope')
  let visibleError = 'different'
  const failed = await lifecycle.run({
    activity: 'save',
    execute: async () => {
      throw new ClientActionFailure('保存失败')
    },
    failureOf: (error) => (error instanceof ClientActionFailure ? String(error.failure) : '未知服务异常'),
    onFailure: (failure) => {
      visibleError = failure
    },
  })

  expect(failed).toEqual({ status: 'failure', error: '保存失败' })
  expect(visibleError).toBe('保存失败')
  expect(lifecycle.getSnapshot()).toEqual({
    busy: false,
    activity: null,
    error: '保存失败',
  })

  const retry = lifecycle.run({
    activity: 'save',
    execute: async () => 'ok',
    failureOf: () => 'retry failed',
  })
  expect(lifecycle.getSnapshot()).toEqual({ busy: true, activity: 'save', error: null })
  await expect(retry).resolves.toEqual({ status: 'success' })
  expect(lifecycle.getSnapshot().error).toBeNull()
})
