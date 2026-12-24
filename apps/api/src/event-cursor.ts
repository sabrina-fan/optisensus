import { failure, isRecord } from './task-service-shared.js'

function parseCursor(value: unknown): number {
  if (typeof value === 'string' && /^\d+$/u.test(value)) return Number(value)
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  failure('INVALID_INPUT')
}

export function parseEventCursor(query: unknown, lastEventId: string | undefined): number {
  const after = isRecord(query) ? query.after : undefined
  if (after !== undefined) return parseCursor(after)
  if (lastEventId !== undefined && lastEventId.trim().length > 0) {
    return parseCursor(lastEventId.trim())
  }
  return 0
}
