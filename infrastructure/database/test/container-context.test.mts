import { bindFailure } from '../support/bind.mts'
import { bindAttempts, bindLog } from './bind-fixture.mts'
import { once } from 'node:events'
import { createServer, type Socket } from 'node:net'
import { probeTransport, selectHostPort } from '../support/transport.mts'
import assert from 'node:assert/strict'
import { probePublication } from '../support/publication.mts'
import { test, type TestContext } from 'node:test'
import { resolveTestDockerContext, verifyEndpoint, waitForPublishedPostgres } from '../support/container.mts'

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

async function listen(t: TestContext, respond: (socket: Socket, request: Buffer) => void, port = 0) {
  const server = createServer((socket) => {
    socket.once('data', (request) => respond(socket, Buffer.from(request)))
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server[Symbol.asyncDispose]())
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return address.port
}

test('宿主分配排除占用端口，返回前释放本次监听', async (t) => {
  const occupied = await listen(t, (socket) => socket.destroy())
  const selected = await selectHostPort()
  assert.notEqual(selected, occupied)
  assert.equal(await listen(t, (socket) => socket.destroy(), selected), selected)
})

test('发布期间 EOF 后恢复，仅发送无认证 SSLRequest', async (t) => {
  const packets: string[] = []
  const port = await listen(t, (socket, request) => {
    packets.push(request.toString('hex'))
    if (packets.length === 1) socket.end()
    else socket.end('N')
  })
  await waitForPublishedPostgres(
    () => probeTransport(port),
    async () => {},
  )
  assert.deepEqual(packets, ['0000000804d2162f', '0000000804d2162f'])
})

test('错误协议、额外字节和无响应均终止探测', async (t) => {
  for (const reply of ['HTTP', 'NN', 'S', '']) {
    let attempts = 0
    const port = await listen(t, (socket) => {
      attempts++
      if (reply) socket.end(reply)
    })
    await assert.rejects(
      waitForPublishedPostgres(() => probeTransport(port, 250)),
      reply ? /响应异常/ : /超时/,
    )
    assert.equal(attempts, 1)
  }
})

test('进入认证或身份查询后 EOF 立即失败，不再次连接或重发查询', async (t) => {
  for (const authenticated of [false, true]) {
    let connections = 0
    let queries = 0
    const port = await listen(t, (socket, request) => {
      connections++
      if (request.toString('hex') === '0000000804d2162f') {
        socket.end('N')
      } else if (!authenticated) {
        socket.end()
      } else {
        // AuthenticationOk, ReadyForQuery
        socket.write(Buffer.from('5200000008000000005a0000000549', 'hex'))
        socket.once('data', (message) => {
          assert.equal(message[0], 0x51)
          queries++
          socket.end()
        })
      }
    })
    await assert.rejects(
      verifyEndpoint(`postgresql://postgres@127.0.0.1:${port}/postgres`, 'fixture'),
      /Connection terminated unexpectedly/,
    )
    assert.equal(connections, 2)
    assert.equal(queries, authenticated ? 1 : 0)
  }
})

test('仅接受本次新建项目、回环 TCP 端口和完整端点的单一 bind 冲突', () => {
  const project = 'optisensus-base002-ffcf659b'
  const log = bindLog(project, 60342)
  assert.ok(bindFailure(project, 60342, log))
  for (const unrelated of [
    log.replaceAll('60342', '60356'),
    log.replaceAll(project, 'optisensus-base002-d8777afd'),
    log.replaceAll('127.0.0.1', '0.0.0.0'),
    log.replaceAll('/tcp', '/udp'),
    log.replaceAll('c'.repeat(64), 'c'.repeat(12)),
    log.replaceAll('address already in use', 'permission denied'),
    log.replace(' Created', ' Recreated'),
    log.replace(' Creating', ' Running'),
    'another compose failure\n' + log,
    log + '\nsecond error',
  ])
    assert.equal(bindFailure(project, 60342, unrelated), undefined)
})

const macOnly = { skip: process.platform !== 'darwin', timeout: 20000 }

test('来宾连续两次占用只换一次项目及端口，前次清理完成后才再启动', macOnly, async () => {
  const { calls, message } = await bindAttempts('twice')
  assert.match(message, /address already in use/u)
  assert.deepEqual(
    calls.map(([action]) => action),
    ['up', 'down', 'up', 'down'],
  )
  assert.deepEqual(calls[0]!.slice(1), calls[1]!.slice(1))
  assert.deepEqual(calls[2]!.slice(1), calls[3]!.slice(1))
  assert.notEqual(calls[0]![1], calls[2]![1])
  assert.notEqual(calls[0]![2], calls[2]![2])
})

for (const [scenario, actions, expected] of [
  ['old-volume', [], /拒绝复用/],
  ['running', ['up'], /无法确认回收/],
  ['wrong-id', ['up'], /无法确认回收/],
  ['wrong-port', ['up'], /无法确认回收/],
  ['residue', ['up', 'down'], /无法确认回收/],
  ['cancel', ['up', 'down'], /^cancelled$/],
  ['down-failed', ['up', 'down', 'down'], /无法确认回收/],
] as const) {
  test(`Colima 绑定失败保护 ${scenario} 不启动第二项目`, macOnly, async () => {
    const { calls, message } = await bindAttempts(scenario)
    assert.deepEqual(
      calls.map(([action]) => action),
      actions,
    )
    assert.match(message, expected)
  })
}
