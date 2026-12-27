import test from 'node:test'
import assert from 'node:assert/strict'
import { upstreamTimeoutMs } from '../lib/identity-proxy.ts'
test('仅 IC 预检 POST 为校验授权图片预留媒体超时', () => {
  const path = '/api/workbench/workspaces/w/workbenches/ic/projects/p/hypit/builds/prepare'
  assert.equal(upstreamTimeoutMs('workbench', path, 'POST'), 120000)
  assert.equal(upstreamTimeoutMs('auth', path, 'POST'), 5000)
  assert.equal(upstreamTimeoutMs('workbench', path, 'GET'), 5000)
  for (const other of [path.replace('/ic/', '/jm/'), path + '/run', path.replace('/prepare', '')])
    assert.equal(upstreamTimeoutMs('workbench', other, 'POST'), 5000)
})
