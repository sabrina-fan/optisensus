import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'
import { bindWebApi } from './support/platform-admin-web.ts'
import { permissionApiRequest } from './support/permissions-web-api.mts'

async function listen(t: TestContext, server: ReturnType<typeof createServer>) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await once(server, 'close')
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return address.port
}
async function fixture(t: TestContext) {
  let failBootstrap = false
  let instance = 'first'
  const calls = { bootstrap: 0, login: 0, writes: 0 }
  const server = createServer((req, res) => {
    req.resume()
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/v1/admin/bootstrap') {
      calls.bootstrap++
      if (failBootstrap) {
        failBootstrap = false
        res.writeHead(503).end('{}')
        return
      }
      res.writeHead(409).end('{}')
    } else if (req.url === '/api/auth/sign-in/email') {
      calls.login++
      res.setHeader('Set-Cookie', `better-auth.session_token=${instance}; Path=/`)
      res.end(JSON.stringify({ user: { id: instance, mustChangePassword: false } }))
    } else if (req.method === 'POST' && req.url === '/v1/admin/users') {
      calls.writes++
      res.writeHead(req.headers.cookie === `better-auth.session_token=${instance}` ? 201 : 401).end('{}')
    } else res.writeHead(404).end('{}')
  })
  const addressPort = await listen(t, server)
  const base = `http://127.0.0.1:${addressPort}`
  const create = async () =>
    (
      await permissionApiRequest(base, '/v1/admin/users', {
        method: 'POST',
        admin: true,
        body: { name: '合成用户' },
      })
    ).status
  function bind() {
    const child = new EventEmitter()
    assert.equal(bindWebApi(addressPort, child), base)
    const exit = () => {
      child.emit('exit')
    }
    t.after(exit)
    return exit
  }
  return {
    calls,
    create,
    bind,
    failNextBootstrap() {
      failBootstrap = true
    },
    replace() {
      instance = 'second'
    },
  }
}

test('同址更换 API 实例后第一次创建用户即成功，写请求不重发', async (t) => {
  const api = await fixture(t)
  assert.equal(await api.create(), 201)
  api.replace()
  assert.equal(await api.create(), 201)
  assert.deepEqual(api.calls, { bootstrap: 2, login: 2, writes: 2 })
})

test('同一实例并发创建用户只初始化和登录一次', async (t) => {
  const api = await fixture(t)
  assert.deepEqual(await Promise.all([api.create(), api.create(), api.create()]), [201, 201, 201])
  assert.deepEqual(api.calls, { bootstrap: 1, login: 1, writes: 3 })
})

test('同址新进程取得独立会话，旧进程延迟退出不影响新进程', async (t) => {
  const api = await fixture(t)
  const exitFirst = api.bind()
  assert.equal(await api.create(), 201)
  api.replace()
  const exitSecond = api.bind()
  assert.deepEqual(await Promise.all([api.create(), api.create()]), [201, 201])
  exitFirst()
  assert.equal(await api.create(), 201)
  assert.deepEqual(api.calls, { bootstrap: 2, login: 2, writes: 4 })
  exitSecond()
  assert.equal(await api.create(), 201)
  assert.deepEqual(api.calls, { bootstrap: 3, login: 3, writes: 5 })
})

test('同一进程初始化失败后释放在途任务，后续显式请求可以重新登录', async (t) => {
  const api = await fixture(t)
  api.bind()
  api.failNextBootstrap()
  await assert.rejects(api.create(), /平台管理员初始化失败/u)
  assert.equal(api.calls.writes, 0)
  assert.equal(await api.create(), 201)
  assert.deepEqual(api.calls, { bootstrap: 2, login: 1, writes: 1 })
})

test('已登录进程的管理写入被拒绝时返回 401，不重发或重登', async (t) => {
  const api = await fixture(t)
  api.bind()
  assert.equal(await api.create(), 201)
  api.replace()
  assert.equal(await api.create(), 401)
  assert.deepEqual(api.calls, { bootstrap: 1, login: 1, writes: 2 })
})
