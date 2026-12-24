export type StatusReply = {
  status: number
  contentType: string
  body: string
}

export const UI001_READY_TRACE = '11111111-1111-4111-8111-111111111111'
export const UI001_UNAVAILABLE_TRACE = '22222222-2222-4222-8222-222222222222'

export const UI001_READY_REPLY: StatusReply = {
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({
    status: 'ready',
    workerReady: true,
    traceId: UI001_READY_TRACE,
    service: 'optisensus-api',
  }),
}

export const UI001_UNAVAILABLE_REPLY: StatusReply = {
  status: 503,
  contentType: 'application/json',
  body: JSON.stringify({
    status: 'unavailable',
    workerReady: false,
    traceId: UI001_UNAVAILABLE_TRACE,
    code: 'PLATFORM_UNAVAILABLE',
    message: '中台服务不可用，请稍后重试',
    retryable: true,
    service: 'optisensus-api',
  }),
}
