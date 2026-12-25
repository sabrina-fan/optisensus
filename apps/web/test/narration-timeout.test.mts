import assert from 'node:assert/strict'
import { test } from 'node:test'
import { upstreamTimeoutMs } from '../lib/identity-proxy.ts'
import { narrationRequestTimeoutMs } from '../lib/narration-client.ts'

const TASK_BASE = '/api/workbench/workspaces/ws/workbenches/jm/projects/proj/jm/tasks/task_1'
const CALIBRATE_PATH = `${TASK_BASE}/calibrate`
const TAIL_FRAME_PATH = `${TASK_BASE}/tail-frame`
const FIRST_SEGMENT_COMPLETE_PATH = `${TASK_BASE}/first-segment/complete`
const REFERENCE_COMPLETE_PATH = `${TASK_BASE}/references/person/uploads/up_1/complete`
const REFERENCE_ATTACH_PATH = `${TASK_BASE}/references/product/attach`
const WARDROBE_EXTRACT_PATH = `${TASK_BASE}/wardrobe/extract`
const COPY_APPEARANCE_PATH = `${TASK_BASE}/copy-appearance`

test('语速校准、尾帧提取与参考处理请求的等待窗口逐级覆盖且不放大普通请求超时', () => {
  for (const path of [
    CALIBRATE_PATH,
    TAIL_FRAME_PATH,
    FIRST_SEGMENT_COMPLETE_PATH,
    REFERENCE_COMPLETE_PATH,
    REFERENCE_ATTACH_PATH,
    WARDROBE_EXTRACT_PATH,
    COPY_APPEARANCE_PATH,
  ]) {
    assert.equal(narrationRequestTimeoutMs(path), 30_000)
    assert.equal(upstreamTimeoutMs('workbench', path), 25_000)
    assert.ok(narrationRequestTimeoutMs(path) > upstreamTimeoutMs('workbench', path))
    assert.ok(upstreamTimeoutMs('workbench', path) > 15_000)
  }
  for (const path of [
    TASK_BASE,
    `${TASK_BASE}/prompts`,
    `${TASK_BASE}/references`,
    `${TASK_BASE}/references/person/uploads`,
    `${TASK_BASE}/references/person/read-grants`,
    `${TASK_BASE}/references/person/remove`,
    `${TASK_BASE}/wardrobe/read-grants`,
  ]) {
    assert.equal(narrationRequestTimeoutMs(path), 15_000)
    assert.equal(upstreamTimeoutMs('workbench', path), 5_000)
  }
})
