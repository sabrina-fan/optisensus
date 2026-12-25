import assert from 'node:assert/strict'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { ScriptDetail, ScriptTaskView } from './script-video-http-flow.mts'

export function modelRequests(simulator: Mp005Simulator, purpose?: string) {
  return simulator.requests.filter((entry) => {
    if (entry.method !== 'POST' || entry.path !== '/v1/models/invocations') return false
    const body = entry.body as { purpose?: string }
    return purpose === undefined || body.purpose === purpose
  })
}

export function modelSubmitBody(entry: { body?: unknown }): Record<string, unknown> {
  return entry.body as Record<string, unknown>
}

export function taskOf(detail: ScriptDetail, kind: 'storyboard' | 'video', itemKey: string): ScriptTaskView {
  const found = detail.tasks.find((task) => task.kind === kind && task.itemKey === itemKey)
  assert.ok(found, `缺少 ${kind} 任务 ${itemKey}`)
  return found
}
