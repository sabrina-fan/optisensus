import type { RemakeFailure, RemakeFrame } from '../../../lib/remake-types.ts'

export type StatusState = 'idle' | 'loading' | 'success' | 'error'

export type StatusLine = {
  state: StatusState
  message: string
  code?: string
}

export type BusyKind = 'import' | 'extract' | 'reconcile' | 'refresh' | null

export const IDLE_STATUS: StatusLine = { state: 'idle', message: '' }

export function rejectedFrameStatus(frame: RemakeFrame): StatusLine {
  const code = frame.error?.code ?? 'REMAKE_FRAME_REJECTED'
  return {
    state: 'error',
    code,
    message: `取帧未生成依据：${frame.error?.message ?? '取帧结果无效'}（${code}）`,
  }
}

export function actionFailure(prefix: string, error: RemakeFailure): StatusLine {
  return {
    state: 'error',
    code: error.code,
    message: `${prefix}${error.message}（${error.code}）`,
  }
}

export function frameActionStatus(frame: RemakeFrame, pendingMessage: string): StatusLine {
  if (frame.status === 'ready') {
    return { state: 'success', message: `取帧完成，已生成依据（${frame.id}）` }
  }
  if (frame.status === 'rejected') return rejectedFrameStatus(frame)
  return { state: 'success', message: pendingMessage }
}
