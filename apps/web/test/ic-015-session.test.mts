import assert from 'node:assert/strict'
import test from 'node:test'
import { speechProfiles } from '../app/ic-015/remake/remake-replica-speech.ts'

test('IC-015 每次从共享会话确认账号，拒绝空白编号，保留登录和改密跳转', async (t) => {
  const routes: string[] = []
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { assign: (url: string) => routes.push(url) } },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  })
  let status = 200
  let state = 'ok'
  let id = 'user1'
  const sessions: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    if (url.endsWith('/capabilities')) return Response.json({ status: 'ok', profiles: [] })
    assert.equal(url, '/api/workbench')
    assert.equal(opts.credentials, 'same-origin')
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.cache, 'no-store')
    sessions.push(id)
    return Response.json({ status: state, user: { id }, code: 'PASSWORD_CHANGE_REQUIRED' }, { status })
  })
  assert.deepEqual(await speechProfiles('ws'), [])
  id = '   '
  await assert.rejects(speechProfiles('ws'), /无法确认当前账号/)
  id = 'user2'
  state = 'denied'
  await assert.rejects(speechProfiles('ws'), /无法确认当前账号/)
  state = 'ok'
  for (status of [401, 403]) await assert.rejects(speechProfiles('ws'), /无法确认当前账号/)
  assert.deepEqual(routes, ['/login', '/change-password'])
  assert.deepEqual(sessions, ['user1', '   ', 'user2', 'user2', 'user2'])
})
