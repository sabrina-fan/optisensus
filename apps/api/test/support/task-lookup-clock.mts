import { channel } from 'node:diagnostics_channel'
import { mock } from 'node:test'

// 仅注入本测试的 API 子进程。保留真实网络、超时与数据库计时。
channel('http.server.request.start').subscribe((message) => {
  const { request } = message as { request: import('node:http').IncomingMessage }
  if (request.url !== '/health') return
  const now = Number(request.headers['x-test-clock-ms'])
  if (!Number.isSafeInteger(now)) return
  mock.timers.reset()
  mock.timers.enable({ apis: ['Date'], now })
})

channel('undici:request:headers').subscribe((message) => {
  const { request, response } = message as { request: { path: string }; response: { statusCode: number } }
  if (!request.path.startsWith('/v2/executions/')) return
  if (response.statusCode === 404) mock.timers.tick(150)
  if (response.statusCode === 503) mock.timers.tick(250)
})
