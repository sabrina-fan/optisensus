import { channel } from 'node:diagnostics_channel'
import type { ServerResponse } from 'node:http'
import type { TestContext } from 'node:test'

// 中台已经执行 DELETE，只控制本次应答。其他版本和并发请求照常通过。
export function pauseHistoryRelease(t: TestContext, platformUrl: string, holderId: string) {
  const events = channel('http.server.request.start')
  const host = new URL(platformUrl).host
  let notify!: () => void
  let reply!: (deliver: boolean) => void
  const started = new Promise<void>((resolve) => {
    notify = resolve
  })
  const delivery = new Promise<boolean>((resolve) => {
    reply = resolve
  })
  const intercept = (message: unknown) => {
    const { response } = message as { response: ServerResponse }
    const req = response.req
    if (req.headers.host !== host || req.method !== 'DELETE') return
    if (!decodeURIComponent(req.url ?? '').endsWith('/holds/' + holderId)) return
    events.unsubscribe(intercept)
    const end = response.end.bind(response)
    t.mock.method(response, 'end', (body: string) => {
      notify()
      void delivery.then((deliver) => {
        if (deliver) end(body)
        else response.destroy()
      })
      return response
    })
  }
  events.subscribe(intercept)
  t.after(() => {
    events.unsubscribe(intercept)
    reply(true)
  })
  return { started, reply }
}
