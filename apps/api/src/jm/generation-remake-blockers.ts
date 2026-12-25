import { errorInfo } from './generation-budget.js'
import type { RemakeBlockerView } from './generation-remake-types.js'

export function pushBlocker(blockers: RemakeBlockerView[], code: string, message: string): void {
  if (blockers.some((blocker) => blocker.code === code)) return
  blockers.push({ code, message })
}

export function pushErrorBlocker(blockers: RemakeBlockerView[], error: unknown): void {
  const info = errorInfo(error)
  pushBlocker(blockers, info.code, info.message)
}
