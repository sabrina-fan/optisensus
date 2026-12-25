import assert from 'node:assert/strict'
import { test } from 'node:test'
import { upstreamTimeoutMs } from '../lib/identity-proxy.ts'
import { narrationRequestTimeoutMs } from '../lib/narration-client.ts'

const CALIBRATE_PATH = '/api/workbench/workspaces/ws/workbenches/jm/projects/proj/jm/tasks/task_1/calibrate'

test('语速校准请求的浏览器、BFF 与后端等待窗口逐级覆盖且不放大普通请求超时', () => {
  assert.equal(narrationRequestTimeoutMs(CALIBRATE_PATH), 30_000)
  assert.equal(upstreamTimeoutMs('workbench', CALIBRATE_PATH), 25_000)
  assert.ok(narrationRequestTimeoutMs(CALIBRATE_PATH) > upstreamTimeoutMs('workbench', CALIBRATE_PATH))
  assert.ok(upstreamTimeoutMs('workbench', CALIBRATE_PATH) > 15_000)
  assert.equal(narrationRequestTimeoutMs(CALIBRATE_PATH.replace('/calibrate', '')), 15_000)
  assert.equal(upstreamTimeoutMs('workbench', CALIBRATE_PATH.replace('/calibrate', '')), 5_000)
})
