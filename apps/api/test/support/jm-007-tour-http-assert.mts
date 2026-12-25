import assert from 'node:assert/strict'
import type { JmTaskView } from './jm-http-types.mts'

export const LOCKED_MESSAGE = '本轮已有生成或提交记录，请先在当前任务重新制作；原视频和记录会保留'

export function taskSettings(task: JmTaskView): Record<string, unknown> {
  const raw = (task as unknown as Record<string, unknown>).tour_settings
  return raw as Record<string, unknown>
}

export function toursOf(task: JmTaskView): Record<string, unknown> {
  return (task as unknown as Record<string, unknown>).tour as Record<string, unknown>
}

export function assertSafeValidation(
  response: { status: number; text: string; body: unknown },
  expected: { status: number; code: string; message?: string },
): void {
  assert.equal(response.status, expected.status, `错误响应异常: ${response.text}`)
  const body = response.body as Record<string, unknown>
  assert.equal(body.code, expected.code)
  if (expected.message !== undefined) assert.equal(body.message, expected.message)
  else assert.ok(typeof body.message === 'string' && body.message.length > 0)
}
