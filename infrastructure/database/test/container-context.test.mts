import assert from 'node:assert/strict'
import { probePublication } from '../support/publication.mts'
import { test } from 'node:test'
import { resolveTestDockerContext, waitForPublishedPostgres } from '../support/container.mts'

test('macOS 始终固定本机 Colima 测试上下文', () => {
  assert.equal(resolveTestDockerContext('darwin', 'default'), 'colima-optisensus')
})

test('Windows 使用 Docker CLI 当前本机上下文而不是硬编码 default', () => {
  assert.equal(resolveTestDockerContext('win32', 'desktop-linux\r\n'), 'desktop-linux')
  assert.equal(resolveTestDockerContext('win32', 'default'), 'default')
  assert.equal(resolveTestDockerContext('win32', undefined), 'default')
})

test('Docker 上下文名称拒绝参数注入和越界值', () => {
  for (const context of ['-remote', 'host;rm', 'x'.repeat(65)]) {
    assert.throws(() => resolveTestDockerContext('win32', context))
  }
})

test('发布端口刚拒绝连接时，待宿主机完成数据库握手后再继续', async () => {
  let attempts = 0
  await waitForPublishedPostgres(async () => {
    attempts += 1
    if (attempts < 3)
      throw Object.assign(new Error('尚未转发'), { code: attempts === 1 ? 'ECONNREFUSED' : '57P03' })
  })
  assert.equal(attempts, 3)
})

test('宿主端口接受套接字后立即关闭时只重试启动握手', async () => {
  let attempts = 0
  await waitForPublishedPostgres(
    async () => {
      attempts += 1
      if (attempts === 1) throw new Error('Connection terminated unexpectedly')
      if (attempts === 2) throw Object.assign(new Error('连接重置'), { code: 'ECONNRESET' })
    },
    async () => {},
  )
  assert.equal(attempts, 3)
})

test('认证失败不重试，发布端口持续不可用也必须有界失败', async () => {
  for (const [code, expected] of [
    ['28P01', 1],
    ['42P01', 1],
    ['ECONNREFUSED', 8],
  ] as const) {
    const failure = Object.assign(new Error('模拟握手失败'), { code })
    let attempts = 0
    let waited = 0
    await assert.rejects(
      waitForPublishedPostgres(
        async () => {
          attempts += 1
          throw failure
        },
        async (ms) => {
          waited += ms
        },
      ),
      (error) => error === failure,
    )
    assert.equal(attempts, expected)
    if (expected === 1) assert.equal(waited, 0)
    else assert.ok(waited >= 5000 && waited < 6000)
  }
})

function publicationFixture() {
  const id = 'a'.repeat(64)
  const state = {
    id,
    healthy: true,
    gone: true,
    cancelled: false,
    stops: 0,
    cleanupFails: false,
    inspected: id,
    project: 'fixture',
    port: 50501,
  }
  const publication = {
    project: 'fixture',
    port: 50501,
    cancelled: () => state.cancelled,
    inspect: () => ({
      id: state.inspected,
      project: state.project,
      port: state.port,
      healthy: state.healthy,
    }),
    gone: () => state.gone,
    stop: async () => {
      state.stops++
      if (state.cleanupFails) throw new Error('cleanup')
    },
  }
  return { state, publication }
}

function simulateFailures(firstCode = 'ECONNREFUSED', errorIndex = 0) {
  const { state, publication } = publicationFixture()
  let attempts = 0
  async function connect() {
    const code = attempts++ === errorIndex ? firstCode : 'ECONNREFUSED'
    throw Object.assign(new Error('合成探测'), {
      code,
      syscall: 'connect',
      address: '127.0.0.1',
      port: 50501,
    })
  }
  return {
    state,
    publication,
    attempts: () => attempts,
    run: () => probePublication(connect, publication, async () => {}),
  }
}

test('仅连续拒绝且同一健康实例成功回收后允许换端口', async () => {
  const { state, run, attempts } = simulateFailures()
  assert.equal(await run(), 'replace')
  assert.equal(attempts(), 8)
  assert.equal(state.stops, 1)
})

test('归属、映射、健康、取消或回收状态异常时禁止更换', async () => {
  for (const change of [
    { inspected: 'b'.repeat(64) },
    { inspected: 'a'.repeat(12) },
    { project: 'other' },
    { port: 50502 },
    { healthy: false },
    { cancelled: true },
    { gone: false },
  ]) {
    const { state, publication, run } = simulateFailures()
    const inspect = publication.inspect
    publication.inspect = () => {
      const snapshot = inspect()
      Object.assign(state, change)
      return snapshot
    }
    await assert.rejects(run(), { code: 'ECONNREFUSED' })
    assert.equal(state.stops, 'gone' in change ? 1 : 0)
  }
  const { state, run } = simulateFailures()
  state.cleanupFails = true
  await assert.rejects(run(), /cleanup/)
})

test('认证、SQL 或混合错误不得触发重新发布', async () => {
  for (const code of ['28P01', '42P01', '57P03', 'ECONNRESET']) {
    const { run, state, attempts } = simulateFailures(code)
    const terminal = code === '28P01' || code === '42P01'
    await assert.rejects(run(), { code: terminal ? code : 'ECONNREFUSED' })
    assert.equal(attempts(), terminal ? 1 : 8)
    assert.equal(state.stops, 0)
  }
})

test('中途重置或回收期间取消均不重新发布', async () => {
  const mixed = simulateFailures('ECONNRESET', 4)
  await assert.rejects(mixed.run(), { code: 'ECONNREFUSED' })
  assert.equal(mixed.state.stops, 0)

  const cancelled = simulateFailures()
  const stop = cancelled.publication.stop
  cancelled.publication.stop = async () => {
    await stop()
    cancelled.state.cancelled = true
  }
  await assert.rejects(cancelled.run(), { code: 'ECONNREFUSED' })
  assert.equal(cancelled.state.stops, 1)
})
