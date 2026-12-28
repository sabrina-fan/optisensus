import { fakeStore, handle } from './support/budgeted-call-failure-fixtures.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { generateKeyPairSync } from 'node:crypto'
import { getEventListeners, once } from 'node:events'
import { createServer, type ServerResponse } from 'node:http'
import { expect, it, onTestFinished } from 'vitest'
import { ModelGatewayClient } from '../src/model-gateway.client.ts'

const caller = { actorId: 'test', ownerNamespace: 'ic' }
const input = {
  purpose: 'text.generate',
  profileKey: 'stream-basic',
  idempotencyKey: 'stream-idle-01',
  parameters: { prompt: '合成流式' },
  input: {},
}

async function loopback(send: (response: ServerResponse) => void) {
  const requests: string[] = []
  let closed: Promise<unknown> | undefined
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`)
    request.resume()
    closed = once(response, 'close')
    response.setHeader('content-type', 'text/event-stream')
    send(response)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  onTestFinished(async () => {
    server.closeAllConnections()
    await server[Symbol.asyncDispose]()
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing loopback port')
  const baseUrl = `http://127.0.0.1:${address.port}`
  const client = new ModelGatewayClient(
    { baseUrl, timeoutMs: 5000, requestTimeoutMs: 200 },
    {
      privateKey: generateKeyPairSync('ed25519').privateKey,
      keyId: 'local',
      issuer: 'test',
      audience: 'test',
      clientId: 'test',
      environment: 'test',
      tenantId: 'local',
      ownerNamespace: 'ic',
      scope: 'platform.probe',
      ttlSeconds: 60,
    },
  )
  const controller = new AbortController()
  return {
    controller,
    client,
    requests,
    open: () => client.openStream(caller, input, 'trace-idle', controller.signal),
    async checkClosed() {
      expect(closed).toBeDefined()
      await closed
      expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
      expect(requests).toEqual(['POST /v1/models/invocations/stream'])
    },
  }
}

it('MP-005 响应头后无正文时中断上游且不重发', async () => {
  const gateway = await loopback((response) => response.flushHeaders())
  const stream = await gateway.open()
  await expect(stream.events.next()).rejects.toMatchObject({ code: 'PLATFORM_UNAVAILABLE' })
  await gateway.checkClosed()
}, 1800)

function frame(event: string, fields: Record<string, unknown>) {
  const data = { contractVersion: SIM005_VERSION, traceId: 'trace-idle', ...fields }
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

const chunk = frame('chunk', { invocationId: 'inv_test', index: 0, delta: '合成' })
const date = '2026-12-26T00:00:00.000Z'
const completed = frame('completed', {
  replayed: false,
  invocation: {
    invocationId: 'inv_test',
    usageId: null,
    status: 'succeeded',
    purpose: input.purpose,
    profileKey: input.profileKey,
    configVersion: 1,
    provider: 'mock',
    modelId: 'stream-v1',
    credentialAlias: 'test',
    parameters: input.parameters,
    inputDigest: '0'.repeat(64),
    providerRequestId: null,
    cancelRequested: false,
    output: { text: '合成' },
    error: null,
    usage: null,
    stream: { complete: true, chunkCount: 1 },
    createdAt: date,
    updatedAt: date,
    completedAt: date,
  },
})

it('MP-005 心跳和分片持续推进时允许跨多个空闲窗口完成', async () => {
  const gateway = await loopback((response) => {
    const parts = [': heartbeat\n\n', 'event: ', chunk.slice(7), ': alive\n\n', completed]
    const timer = setInterval(() => {
      const part = parts.shift()
      if (part !== undefined) response.write(part)
      if (parts.length === 0) clearInterval(timer)
    }, 90)
    response.once('close', () => clearInterval(timer))
    response.flushHeaders()
  })
  const stream = await gateway.open()
  await expect(stream.events.next()).resolves.toMatchObject({ value: { type: 'chunk', delta: '合成' } })
  await expect(stream.events.next()).resolves.toMatchObject({ value: { type: 'completed', replayed: false } })
  await gateway.checkClosed()
  await expect(stream.events.next()).resolves.toMatchObject({ done: true })
})

it('MP-005 分块后停滞仍按空闲超时结束', async () => {
  const gateway = await loopback((response) => response.write(chunk))
  const { events } = await gateway.open()
  await expect(events.next()).resolves.toMatchObject({ value: { type: 'chunk' } })
  await expect(events.next()).rejects.toMatchObject({ code: 'PLATFORM_UNAVAILABLE', status: 503 })
  await gateway.checkClosed()
})

it('MP-005 非成功响应的 JSON 停滞也按网关不可用处理', async () => {
  const gateway = await loopback((response) => {
    response.writeHead(502, { 'content-type': 'application/json' })
    response.write('{')
  })
  await expect(gateway.open()).rejects.toMatchObject({ code: 'PLATFORM_UNAVAILABLE', status: 503 })
  await gateway.checkClosed()
})

it('MP-005 外部信号中断等待中的读取并释放监听', async () => {
  const gateway = await loopback((response) => response.flushHeaders())
  const stream = await gateway.open()
  const pending = stream.events.next()
  gateway.controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  await gateway.checkClosed()
})

it('MP-005 读取前主动取消可重复执行', async () => {
  const gateway = await loopback((response) => response.write(chunk))
  const stream = await gateway.open()
  await new Promise<void>((resolve) => setImmediate(resolve))
  stream.abort()
  stream.abort()
  await expect(stream.events.next()).rejects.toMatchObject({ code: 'PLATFORM_UNAVAILABLE' })
  expect(getEventListeners(gateway.controller.signal, 'abort')).toHaveLength(0)
  await gateway.checkClosed()
})

it('MP-005 下游提前结束迭代立即断开', async () => {
  const gateway = await loopback((response) => response.write(chunk))
  const { events } = await gateway.open()
  await events.next()
  await events.return(undefined)
  expect(getEventListeners(gateway.controller.signal, 'abort')).toHaveLength(0)
  await gateway.checkClosed()
})

it('MP-005 畸形事件保留协议错误并断开', async () => {
  const gateway = await loopback((response) => response.write('event: chunk\ndata: {}\n\n'))
  const { events } = await gateway.open()
  await expect(events.next()).rejects.toMatchObject({ code: 'PLATFORM_RESPONSE_INVALID' })
  await gateway.checkClosed()
})

it('MP-005 预取消不发出请求', async () => {
  const gateway = await loopback((response) => response.flushHeaders())
  gateway.controller.abort()
  await expect(gateway.open()).rejects.toMatchObject({ name: 'AbortError' })
  expect(getEventListeners(gateway.controller.signal, 'abort')).toHaveLength(0)
  expect(gateway.requests).toEqual([])
})

it('MP-005 同一批正文中已缓冲的事件在下游取消后不再交付', async () => {
  const gateway = await loopback((response) => response.write(chunk + completed))
  const { events } = await gateway.open()
  await expect(events.next()).resolves.toMatchObject({ value: { type: 'chunk' } })
  gateway.controller.abort()
  await expect(events.next()).rejects.toMatchObject({ name: 'AbortError' })
  await gateway.checkClosed()
})

it('MP-005 上游异常断开时释放监听且不重放', async () => {
  let socketResponse: ServerResponse | undefined
  const gateway = await loopback((response) => {
    socketResponse = response
    response.write(chunk)
  })
  const { events } = await gateway.open()
  await events.next()
  socketResponse?.destroy()
  await expect(events.next()).rejects.toMatchObject({ code: 'PLATFORM_UNAVAILABLE' })
  await gateway.checkClosed()
})

it('MP-005 下游在首次迭代前归还流也立即释放监听', async () => {
  const gateway = await loopback((response) => response.flushHeaders())
  const { events } = await gateway.open()
  await events.return(undefined)
  expect(getEventListeners(gateway.controller.signal, 'abort')).toHaveLength(0)
  await gateway.checkClosed()
})

it('MP-005 流式建立前的配置拒绝可释放，已返回片段后同码错误仍待核', async () => {
  const failure = { code: 'MODEL_CONFIG_INVALID', message: '合成内部信息', retryable: false }
  const denied = await loopback((response) => {
    response.writeHead(400, { 'content-type': 'application/json' })
    response.end(JSON.stringify(failure))
  })
  const error = await denied.open().catch((cause: unknown) => cause)
  expect(error).toMatchObject({ code: 'MODEL_CONFIG_UNAVAILABLE', status: 503, message: '模型配置暂不可用' })
  const before = fakeStore()
  await expect(before.service.handleError(handle, error)).resolves.toEqual({ kind: 'released' })
  await denied.checkClosed()

  const interrupted = await loopback((response) => response.end(chunk + frame('error', failure)))
  const { service, state } = fakeStore()
  const stream = service.wrapStream({ handle, stream: await interrupted.open(), readDetail: undefined })
  const events = []
  for await (const event of stream.events) events.push(event)
  expect(events.map((event) => event.type)).toEqual(['chunk', 'error'])
  expect(events[1]).toMatchObject({ code: 'MODEL_CONFIG_UNAVAILABLE', message: '模型配置暂不可用' })
  expect(state.releases).toHaveLength(0)
  expect(state.reviews).toHaveLength(1)
  await interrupted.checkClosed()
})

it('MP-005 查单即使与流式提交同路径也不能证明未受理', async () => {
  const gateway = await loopback((response) => {
    response.writeHead(400, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ code: 'MODEL_CONFIG_INVALID' }))
  })
  const error = await gateway.client
    .getInvocation(caller, 'stream', 'trace-idle')
    .catch((cause: unknown) => cause)
  expect(gateway.requests).toEqual(['GET /v1/models/invocations/stream'])
  const { service } = fakeStore()
  await expect(service.handleError(handle, error)).resolves.toMatchObject({ kind: 'review' })
})
