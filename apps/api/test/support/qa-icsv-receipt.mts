import { channel } from 'node:diagnostics_channel'
import type { IncomingMessage, ServerResponse } from 'node:http'

// 只延迟本机模拟器已受理的 HTTP 回执，不改变内容和计量。
export function holdReceipt(url: string) {
  const port = Number(new URL(url).port)
  let accepted!: () => void
  let fail!: (reason: Error) => void
  let release!: () => void
  const ready = new Promise<void>((resolve, reject) => {
    accepted = resolve
    fail = reject
  })
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  const events = channel('http.server.request.start')
  const listen = (message: unknown) => {
    const { request, response } = message as { request: IncomingMessage; response: ServerResponse }
    if (
      request.socket.localPort !== port ||
      request.method !== 'POST' ||
      request.url !== '/v1/models/invocations'
    )
      return
    events.unsubscribe(listen)
    response.end = new Proxy(response.end.bind(response), {
      apply(target, receiver, args) {
        accepted()
        void released.then(() => {
          Reflect.apply(target, receiver, args)
        })
        return response
      },
    })
  }
  events.subscribe(listen)
  const timer = setTimeout(() => {
    fail(new Error('未收到合成模型回执'))
    close()
  }, 12000)
  function close() {
    clearTimeout(timer)
    events.unsubscribe(listen)
    release()
  }
  return { ready, close }
}

// 模型预检与预算查询也可能先抵达模拟器。仅针对受理端点注入行为。
export function beforeSubmission(url: string, action: () => void) {
  const port = Number(new URL(url).port)
  const events = channel('http.server.request.start')
  function listen(message: unknown) {
    const { request } = message as { request: IncomingMessage }
    if (
      request.socket.localPort !== port ||
      request.method !== 'POST' ||
      request.url !== '/v1/models/invocations'
    )
      return
    events.unsubscribe(listen)
    action()
  }
  events.subscribe(listen)
  return () => {
    events.unsubscribe(listen)
  }
}
