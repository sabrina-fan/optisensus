import { createMachine } from 'xstate'
// 离线契约样例。cancel 仅代表中台已确认取消。
export const execution = createMachine({
  initial: 'queued',
  states: {
    queued: { on: { start: 'running', cancel: 'cancelled' } },
    running: { on: { complete: 'succeeded', fail: 'failed', cancel: 'cancelled' } },
    succeeded: { type: 'final' },
    failed: { type: 'final' },
    cancelled: { type: 'final' },
  },
})
