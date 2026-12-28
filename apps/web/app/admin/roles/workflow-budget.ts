import { parseCnyInput } from '../../../lib/cny.ts'
import type { Bench } from './access.ts'

export const model = 'frame-model-v1'
export const tasks = {
  ic: { node_frame: '画布节点取帧' },
  cy: { clip_frame: '剪辑预览', clip_sample: '剪辑样片' },
  jm: { narration_tail_frame: '分段尾帧', narration_compose: '口播合成' },
} as const
export type Scope = { space: string; workbench: Bench; entitlementId: string }
export type Member = { userId: string; name: string }
export type Limits = { fee: string | null; time: number | null }
export type Change =
  | { kind: 'fee'; value: string }
  | { kind: 'time'; value: string }
  | { kind: 'price'; task: string; fee: string; time: string }

function money(raw: string) {
  const value = parseCnyInput(raw)
  if (
    !value ||
    value.amount === '0.000000' ||
    BigInt(value.amount.replace('.', '')) > BigInt(Number.MAX_SAFE_INTEGER)
  )
    return
  return value
}
function millis(raw: string) {
  if (typeof raw === 'string' && /^[1-9]\d*$/u.test(raw) && Number.isSafeInteger(Number(raw)))
    return Number(raw)
  return undefined
}
export function values(change: Change) {
  if (change.kind === 'fee') return { fee: money(change.value) }
  if (change.kind === 'time') return { time: millis(change.value) }
  return { fee: money(change.fee), time: millis(change.time) }
}
export function describe(change: Change, wb: Bench) {
  const { fee, time } = values(change)
  if (change.kind === 'fee') return fee ? '费用上限 ' + fee.amount + ' 元' : null
  if (change.kind === 'time') return time ? '计算上限 ' + time + ' 毫秒' : null
  if (change.kind !== 'price') return null
  const task = Object.entries(tasks[wb]).find(([key]) => key === change.task)
  if (!task || !fee || !time) return null
  return task[1] + ' · 每次预留 ' + fee.amount + ' 元和 ' + time + ' 毫秒'
}
