import { asRecord } from './identity-client.ts'
import { JM_PROMPT_BUDGET } from './narration-prompt-parse.ts'

// 与 JM 存储规则一致，每段只为实际物化的提示词单列预算。
// 每 UTF-16 单元至多占 3 个 UTF-8 字节，超出部分仍计入原信封。
const maxSegments = 2000
const promptBytes = JM_PROMPT_BUDGET * 3
type ExpandedLimit = { base: number; maximum: number; prompts: boolean }
export type ResponseLimit = number | ExpandedLimit

export function expandedLimit(taskBytes: number, prompts: boolean): ExpandedLimit {
  const copies = prompts ? 3 : 1
  return { base: taskBytes * copies, maximum: (taskBytes + maxSegments * promptBytes) * copies, prompts }
}

function materializedBytes(rows: unknown, includeAutomatic: boolean): number {
  if (!Array.isArray(rows) || rows.length > maxSegments) return 0
  let total = 0
  for (const row of rows) {
    const segment = asRecord(row)
    if (!segment) return 0
    total += promptSize(segment.prompt)
    if (includeAutomatic) total += promptSize(segment.auto_prompt)
  }
  return total
}

function promptSize(value: unknown) {
  if (typeof value !== 'string') return 0
  const serialized = JSON.stringify(value.slice(0, JM_PROMPT_BUDGET)).slice(1, -1)
  return Buffer.byteLength(serialized.slice(0, JM_PROMPT_BUDGET))
}

export function withinResponseLimit(limit: ResponseLimit, size: number, parsed: unknown): boolean {
  const response = asRecord(parsed)
  if (!response) return false
  if (typeof limit === 'number') return true
  const extra = size - limit.base
  if (extra <= 0) return true
  const task = response.task
  if (!task || typeof task !== 'object' || !('segments' in task)) return false
  const bytes = materializedBytes(task.segments, false)
  return extra <= bytes + (limit.prompts ? materializedBytes(response.segments, true) : 0)
}
