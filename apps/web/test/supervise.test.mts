import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { supervise } from '../scripts/supervise.mts'

class FakeChild extends EventEmitter {
  kills: NodeJS.Signals[] = []
  kill(signal: NodeJS.Signals) {
    this.kills.push(signal)
    if (signal === 'SIGKILL') setImmediate(() => this.emit('exit', null, 'SIGKILL'))
    return true
  }
}

function harness(child: FakeChild, timeoutMs = 20) {
  let handler: ((signal: NodeJS.Signals) => void) | undefined
  const exits: number[] = []
  supervise(child, {
    timeoutMs,
    exit: (code) => exits.push(code),
    onSignal: (next) => {
      handler = next
    },
  })
  return {
    exits,
    signal(signal: NodeJS.Signals) {
      assert.ok(handler, '应注册信号处理')
      handler(signal)
    },
  }
}

test('子进程被外部信号终止时父进程返回失败码', () => {
  const child = new FakeChild()
  const run = harness(child)
  child.emit('exit', null, 'SIGTERM')
  assert.deepEqual(run.exits, [1])
})

test('父进程收到信号转发并等待子进程优雅退出', () => {
  const child = new FakeChild()
  const run = harness(child)
  run.signal('SIGTERM')
  assert.deepEqual(child.kills, ['SIGTERM'])
  child.emit('exit', 0, null)
  assert.deepEqual(run.exits, [0])
})

test('子进程忽略信号时超时强杀并返回失败码', async () => {
  const child = new FakeChild()
  const run = harness(child, 15)
  run.signal('SIGTERM')
  assert.deepEqual(child.kills, ['SIGTERM'])
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.deepEqual(child.kills, ['SIGTERM', 'SIGKILL'])
  assert.deepEqual(run.exits, [1])
})
