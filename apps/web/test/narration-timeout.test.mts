import assert from 'node:assert/strict'
import { test } from 'node:test'
import { upstreamTimeoutMs } from '../lib/identity-proxy.ts'
import { narrationRequestTimeoutMs } from '../lib/narration-client.ts'

const TASK_BASE = '/api/workbench/workspaces/ws/workbenches/jm/projects/proj/jm/tasks/task_1'
const CALIBRATE_PATH = `${TASK_BASE}/calibrate`
const TAIL_FRAME_PATH = `${TASK_BASE}/tail-frame`
const FIRST_SEGMENT_COMPLETE_PATH = `${TASK_BASE}/first-segment/complete`

test('语速校准与尾帧提取请求的浏览器、BFF 与后端等待窗口逐级覆盖且不放大普通请求超时', () => {
  for (const path of [CALIBRATE_PATH, TAIL_FRAME_PATH, FIRST_SEGMENT_COMPLETE_PATH]) {
    assert.equal(narrationRequestTimeoutMs(path), 30_000)
    assert.equal(upstreamTimeoutMs('workbench', path), 25_000)
    assert.ok(narrationRequestTimeoutMs(path) > upstreamTimeoutMs('workbench', path))
    assert.ok(upstreamTimeoutMs('workbench', path) > 15_000)
  }
  assert.equal(narrationRequestTimeoutMs(TASK_BASE), 15_000)
  assert.equal(upstreamTimeoutMs('workbench', TASK_BASE), 5_000)
  assert.equal(narrationRequestTimeoutMs(`${TASK_BASE}/prompts`), 15_000)
  assert.equal(upstreamTimeoutMs('workbench', `${TASK_BASE}/prompts`), 5_000)
})
