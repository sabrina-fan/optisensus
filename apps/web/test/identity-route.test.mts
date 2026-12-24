import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GET as authGet, POST as authPost } from '../app/api/auth/[...path]/route.ts'
import { readSessionCookie } from '../lib/api-base.ts'
import { GET as workbenchGet, PUT as workbenchPut } from '../app/api/workbench/[...path]/route.ts'
import { jsonRequest, withUpstream, type Observation } from './support/route-upstream.mts'

test('认证 BFF 转发路径、Cookie、请求体与允许的会话 Cookie，不泄露无关头', async () => {
  let seen: Observation = { body: '' }
  await withUpstream(
    (observation) => {
      seen = observation
      return {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Set-Cookie': [
            'better-auth.session_token=signed.session; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600',
            'other_cookie=should-not-forward; Path=/',
          ],
          'X-Upstream-Secret': 'must-not-leak',
        },
        body: JSON.stringify({ ok: true }),
      }
    },
    async () => {
      const request = jsonRequest('/api/auth/sign-in/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'better-auth.session_token=old; other=ignored',
          Origin: 'http://127.0.0.1',
          'Sec-Fetch-Site': 'same-origin',
          'User-Agent': 'Optisensus-Test/1.0',
          'X-Upstream-Secret': 'client-value',
        },
        body: JSON.stringify({ email: 'test@example.test', password: 'synthetic-password' }),
      })
      const response = await authPost(request)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8')
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
      assert.equal(response.headers.get('x-upstream-secret'), null)
      const cookies = response.headers.getSetCookie()
      assert.equal(cookies.length, 1)
      assert.match(cookies[0] ?? '', /^better-auth\.session_token=signed\.session;/u)
      assert.deepEqual(await response.json(), { ok: true })
    },
  )
  assert.equal(seen.method, 'POST')
  assert.equal(seen.url, '/api/auth/sign-in/email')
  assert.equal(seen.cookie, 'better-auth.session_token=old; other=ignored')
  assert.equal(seen.contentType, 'application/json')
  assert.equal(seen.origin, 'http://127.0.0.1')
  assert.equal(seen.userAgent, 'Optisensus-Test/1.0')
  assert.deepEqual(JSON.parse(seen.body), {
    email: 'test@example.test',
    password: 'synthetic-password',
  })
})

test('认证 BFF 拒绝跨站状态变更请求且不访问上游', async () => {
  let called = false
  await withUpstream(
    () => {
      called = true
      return { status: 200, body: '{}' }
    },
    async () => {
      const crossSite = await authPost(
        jsonRequest('/api/auth/sign-in/email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://attacker.example',
            'Sec-Fetch-Site': 'cross-site',
          },
          body: '{}',
        }),
      )
      assert.equal(crossSite.status, 403)
      assert.deepEqual(await crossSite.json(), {
        code: 'AUTH_ORIGIN_FORBIDDEN',
        message: '请求来源不受信任',
      })
      const badOrigin = await authPost(
        jsonRequest('/api/auth/sign-in/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: 'not-a-url' },
          body: '{}',
        }),
      )
      assert.equal(badOrigin.status, 403)
    },
  )
  assert.equal(called, false)
})

test('认证 BFF 在 Next 内部 URL 与访问 Host 不同时仍按公开同源校验', async () => {
  await withUpstream(
    () => ({ status: 200, body: '{}' }),
    async () => {
      const request = new Request('http://localhost/api/auth/sign-in/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Host: '127.0.0.1:4310',
          Origin: 'http://127.0.0.1:4310',
          'Sec-Fetch-Site': 'same-origin',
        },
        body: '{}',
      })
      const response = await authPost(request)
      assert.equal(response.status, 200)
    },
  )
})

test('认证 BFF 配置公网 Origin 后拒绝伪造 Host 同源请求', async () => {
  const previous = process.env.OPTISENSUS_PUBLIC_WEB_URL
  process.env.OPTISENSUS_PUBLIC_WEB_URL = 'https://workbench.example.test'
  try {
    let called = false
    await withUpstream(
      () => {
        called = true
        return { status: 200, body: '{}' }
      },
      async () => {
        const request = new Request('http://localhost/api/auth/sign-in/email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Host: 'attacker.example',
            Origin: 'http://attacker.example',
            'Sec-Fetch-Site': 'same-origin',
          },
          body: '{}',
        })
        const response = await authPost(request)
        assert.equal(response.status, 403)
      },
    )
    assert.equal(called, false)
  } finally {
    if (previous === undefined) delete process.env.OPTISENSUS_PUBLIC_WEB_URL
    else process.env.OPTISENSUS_PUBLIC_WEB_URL = previous
  }
})

test('认证 BFF 对公开注册直接请求透传 403 安全载荷，并校验查询与路径', async () => {
  await withUpstream(
    () => ({
      status: 403,
      body: JSON.stringify({ code: 'SIGN_UP_DISABLED', message: '公开注册已关闭，请联系管理员分配账号' }),
    }),
    async () => {
      const signUp = await authPost(
        jsonRequest('/api/auth/sign-up/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'public@example.test', password: 'synthetic-password' }),
        }),
      )
      assert.equal(signUp.status, 403)
      assert.deepEqual(await signUp.json(), {
        code: 'SIGN_UP_DISABLED',
        message: '公开注册已关闭，请联系管理员分配账号',
      })
      assert.equal(signUp.headers.getSetCookie().length, 0)
    },
  )

  await withUpstream(
    () => ({ status: 200, body: '{}' }),
    async () => {
      const traversal = await authGet(jsonRequest('/api/auth/sign-in%2F..%2Fadmin/users'))
      assert.equal(traversal.status, 400)
      assert.equal(((await traversal.json()) as { code: string }).code, 'AUTH_INVALID_PATH')
      const wrongMethod = await authGet(jsonRequest('/api/auth/sign-in/email'))
      assert.equal(wrongMethod.status, 200)
    },
  )
})

test('工作台 BFF 允许 GET、POST 与 PUT，转发会话并只回传脱敏探针结果', async () => {
  let seen: Observation = { body: '' }
  await withUpstream(
    (observation) => {
      seen = observation
      return {
        status: 200,
        body: JSON.stringify({
          status: 'ok',
          traceId: '11111111-1111-4111-8111-111111111111',
          probe: { service: 'platform-api', subject: { issuer: 'optisensus-api' }, jti: 'jti-1' },
        }),
      }
    },
    async () => {
      const request = jsonRequest('/api/workbench/platform-probe', {
        headers: { Cookie: 'better-auth.session_token=signed.session', Accept: 'application/json' },
      })
      const response = await workbenchGet(request)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.getSetCookie().length, 0)
      const body = (await response.json()) as { probe: { service: string } }
      assert.equal(body.probe.service, 'platform-api')
    },
  )
  assert.equal(seen.method, 'GET')
  assert.equal(seen.url, '/v1/workbench/platform-probe')
  assert.equal(seen.cookie, 'better-auth.session_token=signed.session')
})

test('上游不可用、非 JSON、错误状态与超大请求均返回安全错误', async () => {
  const previous = process.env.OPTISENSUS_API_BASE_URL
  process.env.OPTISENSUS_API_BASE_URL = 'http://127.0.0.1:1'
  try {
    const down = await authGet(jsonRequest('/api/auth/get-session'))
    assert.equal(down.status, 503)
    assert.deepEqual(await down.json(), {
      code: 'AUTH_UPSTREAM_UNAVAILABLE',
      message: '业务服务暂不可用，请稍后重试',
    })
  } finally {
    if (previous === undefined) delete process.env.OPTISENSUS_API_BASE_URL
    else process.env.OPTISENSUS_API_BASE_URL = previous
  }

  await withUpstream(
    () => ({
      status: 200,
      headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'better-auth.session_token=evil; Path=/' },
      body: '<html>not json</html>',
    }),
    async () => {
      const invalid = await authGet(jsonRequest('/api/auth/get-session'))
      assert.equal(invalid.status, 502)
      assert.equal(invalid.headers.getSetCookie().length, 0)
      assert.deepEqual(await invalid.json(), {
        code: 'AUTH_UPSTREAM_RESPONSE_INVALID',
        message: '业务响应异常，请稍后重试',
      })
    },
  )

  await withUpstream(
    () => ({ status: 500, body: JSON.stringify({ code: 'INTERNAL_ERROR', message: '上游细节' }) }),
    async () => {
      const failed = await authPost(
        jsonRequest('/api/auth/sign-in/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }),
      )
      assert.equal(failed.status, 503)
      const body = (await failed.json()) as { code: string; message: string }
      assert.equal(body.code, 'AUTH_UPSTREAM_UNAVAILABLE')
      assert.ok(!JSON.stringify(body).includes('上游细节'))
    },
  )

  const tooLarge = await authPost(
    jsonRequest('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'x'.repeat(65 * 1024),
    }),
  )
  assert.equal(tooLarge.status, 413)
  assert.equal(((await tooLarge.json()) as { code: string }).code, 'AUTH_PAYLOAD_TOO_LARGE')
})

test('认证 BFF 转发 HTTPS __Secure- 前缀的 Better Auth Set-Cookie 并拒绝无关 Cookie', async () => {
  let seen: Observation = { body: '' }
  await withUpstream(
    (observation) => {
      seen = observation
      return {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Set-Cookie': [
            '__Secure-better-auth.session_token=secure.signed; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=3600',
            '__Secure-better-auth.session_data=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0',
            '__Secure-evil=should-not-forward; Path=/; Secure',
            'unrelated_cookie=should-not-forward; Path=/',
          ],
        },
        body: JSON.stringify({ ok: true }),
      }
    },
    async () => {
      const request = jsonRequest('/api/auth/get-session', {
        headers: { Cookie: '__Secure-better-auth.session_token=secure.signed' },
      })
      const response = await authGet(request)
      assert.equal(response.status, 200)
      const cookies = response.headers.getSetCookie()
      assert.equal(cookies.length, 2)
      assert.match(cookies[0] ?? '', /^__Secure-better-auth\.session_token=secure\.signed;/u)
      assert.match(cookies[0] ?? '', /Secure/u)
      assert.match(cookies[1] ?? '', /^__Secure-better-auth\.session_data=;/u)
      assert.ok(cookies.every((cookie) => !cookie.includes('evil') && !cookie.includes('unrelated')))
    },
  )
  assert.equal(seen.method, 'GET')
  assert.equal(seen.url, '/api/auth/get-session')
  assert.equal(seen.cookie, '__Secure-better-auth.session_token=secure.signed')
})

test('网页会话读取兼容 HTTP 与 HTTPS 的 Better Auth Cookie 名称并拒绝其他 Cookie', () => {
  const storeOf = (cookies: Record<string, string>) => ({
    get: (name: string) => {
      const value = cookies[name]
      return value === undefined ? undefined : { value }
    },
  })
  assert.equal(
    readSessionCookie(storeOf({ 'better-auth.session_token': 'plain.value' })),
    'better-auth.session_token=plain.value',
  )
  assert.equal(
    readSessionCookie(storeOf({ '__Secure-better-auth.session_token': 'secure.value' })),
    '__Secure-better-auth.session_token=secure.value',
  )
  assert.equal(readSessionCookie(storeOf({ other_cookie: 'ignored' })), undefined)
})

test('工作台 BFF 转发模型配置 PUT 草稿请求并校验同源', async () => {
  let seen: Observation = { body: '' }
  await withUpstream(
    (observation) => {
      seen = observation
      return {
        status: 200,
        body: JSON.stringify({ status: 'ok', profile: { profileKey: 'chat-default' } }),
      }
    },
    async () => {
      const request = jsonRequest(
        '/api/workbench/workspaces/ws-1/workbenches/ic/models/admin/profiles/chat-default',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Cookie: 'better-auth.session_token=signed.session',
            Origin: 'http://127.0.0.1',
            'Sec-Fetch-Site': 'same-origin',
          },
          body: JSON.stringify({ config: { provider: 'vendor-a', modelId: 'text-basic' } }),
        },
      )
      const response = await workbenchPut(request)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
      assert.deepEqual(await response.json(), {
        status: 'ok',
        profile: { profileKey: 'chat-default' },
      })
    },
  )
  assert.equal(seen.method, 'PUT')
  assert.equal(seen.url, '/v1/workbench/workspaces/ws-1/workbenches/ic/models/admin/profiles/chat-default')
  assert.equal(seen.cookie, 'better-auth.session_token=signed.session')
  assert.equal(seen.contentType, 'application/json')
  assert.deepEqual(JSON.parse(seen.body), {
    config: { provider: 'vendor-a', modelId: 'text-basic' },
  })
})

test('工作台 BFF 拒绝跨站模型配置 PUT 请求且不访问上游', async () => {
  let called = false
  await withUpstream(
    () => {
      called = true
      return { status: 200, body: '{}' }
    },
    async () => {
      const crossSite = await workbenchPut(
        jsonRequest('/api/workbench/workspaces/ws-1/workbenches/ic/models/admin/profiles/chat-default', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://attacker.example',
            'Sec-Fetch-Site': 'cross-site',
          },
          body: '{}',
        }),
      )
      assert.equal(crossSite.status, 403)
      assert.equal(((await crossSite.json()) as { code: string }).code, 'WORKBENCH_ORIGIN_FORBIDDEN')
    },
  )
  assert.equal(called, false)
})
