import type { JmTask } from '../../../../../../lib/narration-types.ts'

function validSegmentRows(task: JmTask): { text: string; duration: number }[] | null {
  if (task.segments.length === 0 || task.segments.length > 200) return null
  const rows = task.segments.map((segment) => ({
    text: typeof segment.text === 'string' ? segment.text : '',
    duration: typeof segment.duration === 'number' ? segment.duration : 0,
  }))
  const valid = rows.every(
    (row) =>
      row.text.trim().length > 0 && Number.isInteger(row.duration) && row.duration >= 5 && row.duration <= 30,
  )
  return valid ? rows : null
}

export function restartBodyOf(task: JmTask, requestKey: string): Record<string, unknown> {
  const segments = validSegmentRows(task)
  const body: Record<string, unknown> = {
    id: task.id,
    confirmed: true,
    mode: 'reuse',
    request_key: requestKey,
    expectedVersion: task.version,
    name: task.name,
    scene: task.scene,
    speed: task.speed,
    // 复用当前版本时，服务器沿用原预算，不将未核币种的历史数字再次提交。
    ...(task.budget_cny ? { budget_cny: task.budget_cny } : {}),
    duration_source: task.duration_source,
    expected_seconds: task.expected_seconds,
    shooting_mode: task.shooting_mode,
    wardrobe: task.wardrobe,
  }
  if (segments) {
    body.segments = segments
    const joined = segments.map((row) => row.text).join('')
    if (task.script === joined) body.script = task.script
  } else {
    body.script = task.script
  }
  return body
}

export function newRequestKey(task: JmTask): string {
  const suffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `web-${task.id}-r${task.round_number + 1}-${suffix}`
}
