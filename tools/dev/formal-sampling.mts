// 公开执行状态从受理后开始。提交结果不明和 204 补交由 Frame.tla 的 Send、Absent、LateAccept 描述。
// cancelRequested 表示收到 202，只有查到取消终态才发送 cancel。
export const samplingEvents = {
  queued: ['accepted', 'duplicate'],
  running: ['start', 'cancelRequested'],
  succeeded: ['start', 'cancelRequested', 'complete', 'cancel', 'duplicate'],
  failed: ['start', 'fail', 'complete'],
  cancelled: ['start', 'cancelRequested', 'cancel', 'complete', 'duplicate'],
} as const
