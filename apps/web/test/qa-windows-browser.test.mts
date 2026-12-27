import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { Script } from 'node:vm'
import { chromium, type Page, type Route } from '@playwright/test'
import { windowsPageSetup } from './support/qa-windows-browser.mts'
import { pipeTransport, sshArgs } from './support/qa-windows-browser-ssh.mts'
import { windowsScript } from './support/qa-windows-browser-driver.mts'

test('只启动 sunlan 固定浏览器脚本，禁用转发与连接复用', () => {
  for (const engine of ['chrome', 'edge'] as const) {
    const args = sshArgs(engine)
    assert.deepEqual(args.slice(0, 7), [
      '-T',
      '-o',
      'ClearAllForwardings=yes',
      '-o',
      'BatchMode=yes',
      '-o',
      'ControlPath=none',
    ])
    assert.equal(args.at(-2), 'sunlan')
    assert.equal(args.at(-1), 'node -e "' + windowsScript(engine) + '"')
    assert.match(windowsScript(engine), /--remote-debugging-pipe/u)
    assert.doesNotMatch(
      windowsScript(engine),
      /--remote-debugging-port|--no-sandbox|new Function|eval\(|["%$\n]/u,
    )
  }
  assert.throws(() => sshArgs('unknown' as 'chrome'))
})

test('白名单拒绝空列表、非标准地址、非法端口和附带信息', () => {
  for (const origin of [
    'http://localhost:81',
    'http://127.1:81',
    'http://127.0.0.1:0',
    'http://127.0.0.1:65536',
    'http://secret@127.0.0.1:81',
    'https://127.0.0.1:81/?secret',
  ]) {
    assert.throws(() => windowsPageSetup([origin]), { message: '无效的回环服务来源' })
  }
  assert.throws(() => windowsPageSetup([]))
})

function readFrame(stream: PassThrough) {
  const frame: unknown = stream.read()
  assert.ok(Buffer.isBuffer(frame))
  return frame.toString()
}

function simulateDriver() {
  const stdin = new PassThrough()
  const input = new PassThrough()
  const outputPipe = new PassThrough()
  const browser = Object.assign(new EventEmitter(), {
    pid: 321,
    exitCode: null,
    signalCode: null,
    stdio: [null, null, null, input, outputPipe],
  })
  const output = new PassThrough()
  const killed: string[][] = []
  const removed: string[] = []
  const exits: number[] = []
  const timers: (() => void)[] = []
  const modules = new Map<string, unknown>([
    [
      'node:child_process',
      {
        spawn: () => browser,
        execFileSync: (_file: string, args: string[]) => killed.push(args),
      },
    ],
    [
      'node:fs',
      {
        existsSync: () => true,
        mkdtempSync: () => 'synthetic-profile',
        rmSync: (path: string) => removed.push(path),
      },
    ],
    ['node:os', { tmpdir: () => 'synthetic' }],
    ['node:path', { join: (...parts: string[]) => parts.join('/') }],
  ])
  const processStub = Object.assign(new EventEmitter(), {
    stdin,
    platform: 'win32',
    env: { ProgramFiles: 'synthetic', SystemRoot: 'synthetic' },
    stdout: output,
    exit: (code: number) => exits.push(code),
  })
  new Script(windowsScript('chrome')).runInNewContext({
    require: (name: string) => modules.get(name),
    process: processStub,
    setTimeout: (callback: () => void) => timers.push(callback),
  })
  return { stdin, input, outputPipe, browser, output, killed, removed, exits, timers }
}

test('模拟浏览器就绪后断开输入，仅回收本次进程树和临时目录一次', () => {
  const session = simulateDriver()
  session.stdin.write('{"id":1}\0')
  assert.equal(readFrame(session.input), '{"id":1}\0')
  session.outputPipe.write('{"id":1,"result":{}}\0')
  assert.equal(readFrame(session.output), '{"id":1,"result":{}}\0')
  session.stdin.emit('end')
  session.stdin.emit('close')
  assert.deepEqual(
    session.killed.map((args) => [...args]),
    [['/PID', '321', '/T', '/F']],
  )
  assert.deepEqual(session.removed, ['synthetic-profile'])
  assert.deepEqual(session.exits, [0])
})

test('模拟浏览器在就绪前退出，不再按已退出的 PID 清理', () => {
  const session = simulateDriver()
  Object.assign(session.browser, { exitCode: 1 })
  session.browser.emit('exit', 1)
  assert.equal(session.output.read(), null)
  assert.deepEqual(session.killed, [])
  assert.deepEqual(session.removed, ['synthetic-profile'])
  assert.deepEqual(session.exits, [1])
})

test('模拟浏览器正常退出时按成功收口并清理临时目录', () => {
  const session = simulateDriver()
  Object.assign(session.browser, { exitCode: 0 })
  session.browser.emit('exit', 0)
  assert.deepEqual(session.killed, [])
  assert.deepEqual(session.removed, ['synthetic-profile'])
  assert.deepEqual(session.exits, [0])
})

test('模拟控制连接失效后触发远端超时保护', () => {
  const session = simulateDriver()
  session.timers[0]!()
  assert.deepEqual(session.exits, [1])
  assert.equal(session.killed.length, 1)
  assert.deepEqual(session.removed, ['synthetic-profile'])
})

test('CDP 管道按 NUL 分帧，支持 UTF-8 跨块、合并消息和异常关闭', () => {
  const input = new PassThrough()
  const output = new PassThrough()
  const transport = pipeTransport(input, output)
  const received: object[] = []
  let closed = 0
  transport.onmessage = (message) => received.push(message)
  transport.onclose = () => closed++
  transport.send({ id: 1, method: 'Browser.getVersion' })
  assert.equal(readFrame(input), '{"id":1,"method":"Browser.getVersion"}\0')
  const frames = Buffer.from('{"id":1,"result":"中文"}\0{"method":"event"}\0')
  const split = frames.indexOf('中') + 1
  output.write(frames.subarray(0, split))
  output.write(frames.subarray(split))
  assert.deepEqual(received, [{ id: 1, result: '中文' }, { method: 'event' }])
  output.write('secret\0')
  assert.equal(input.writableEnded, true)
  transport.close()
  assert.equal(closed, 1)
})

test('合成页面仅回填指定服务，保留分段与会话，拒绝跳转、其他来源和弹窗', async () => {
  const blocked: string[] = []
  type Handler = (route: Route) => Promise<void>
  let handle!: Handler
  let fallback!: Handler
  const context = {
    route: (_pattern: string, fn: Handler) => {
      fallback = fn
    },
    routeWebSocket: () => undefined,
  }
  await windowsPageSetup(['http://127.0.0.1:8080/'])(
    {
      context: () => context,
      route: (_pattern: string, fn: Handler) => {
        handle = fn
      },
    } as unknown as Page,
    blocked,
  )
  let url = 'http://127.0.0.1:8080/movie'
  let status = 206
  const headers = { range: 'bytes=12-24', cookie: 'session=synthetic' }
  const response = { status: () => status, dispose: async () => undefined }
  const fetched: unknown[] = []
  const fulfilled: unknown[] = []
  let aborted = 0
  const route = {
    request: () => ({ url: () => url, allHeaders: async () => headers }),
    fetch: async (options: unknown) => {
      fetched.push(options)
      return response
    },
    fulfill: async (options: unknown) => {
      fulfilled.push(options)
    },
    abort: async () => {
      aborted++
    },
  } as unknown as Route
  await handle(route)
  await fallback(route)
  status = 302
  await handle(route)
  for (url of [
    'http://127.0.0.1:8081/',
    'https://127.0.0.1:8080/',
    'http://secret@127.0.0.1:8080/',
    'https://external.invalid/secret',
  ])
    await handle(route)
  assert.equal(fetched.length, 2)
  assert.deepEqual(fetched[0], { headers, maxRedirects: 0 })
  assert.deepEqual(fulfilled, [{ response }])
  assert.equal(aborted, 6)
  assert.equal(blocked.length, 6)
  assert.doesNotMatch(JSON.stringify(blocked), /secret/u)
})

test('Playwright 通过内存 CDP 管道握手并关闭会话', { timeout: 5000 }, async () => {
  const input = new PassThrough()
  const output = new PassThrough()
  input.on('data', (chunk: Buffer) => {
    const message: unknown = JSON.parse(chunk.toString().slice(0, -1))
    assert.ok(message && typeof message === 'object' && 'id' in message && 'method' in message)
    const { id, method } = message
    assert.ok(typeof id === 'number' && typeof method === 'string')
    const result =
      method === 'Browser.getVersion' ? { product: 'Chrome/130.0.0.0', userAgent: 'Synthetic' } : {}
    setImmediate(() => output.write(JSON.stringify({ id, result }) + '\0'))
  })
  const browser = await chromium.connectOverCDP(pipeTransport(input, output), { timeout: 2000 })
  try {
    assert.equal(browser.version(), '130.0.0.0')
  } finally {
    await browser.close()
  }
  assert.ok(input.writableEnded)
})
