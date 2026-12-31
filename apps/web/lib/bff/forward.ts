import { cancelBody, requestSignalWithTimeout, streamingInit } from '../proxy-body.ts'
import { unavailable, type BusinessDomain } from './boundary.ts'

type BusinessRequest = {
  request: Request
  domain: BusinessDomain
  timeoutMs: number | 'event-stream'
  headers: Headers
  body: ArrayBuffer | ReadableStream<Uint8Array> | undefined
  send: (init: RequestInit) => Promise<Response>
  relay: (upstream: Response) => Promise<Response>
}

export async function forwardBusiness(input: BusinessRequest): Promise<Response> {
  const { request, domain, timeoutMs, headers, body } = input
  const signal = timeoutMs === 'event-stream' ? request.signal : requestSignalWithTimeout(request, timeoutMs)
  const init = streamingInit(
    {
      method: request.method,
      headers,
      ...(body === undefined ? {} : { body }),
      redirect: 'error',
      cache: 'no-store',
      signal,
    },
    body instanceof ReadableStream,
  )
  try {
    signal.throwIfAborted()
    const upstream = await input.send(init)
    if (upstream.status >= 500) {
      await cancelBody(upstream)
      console.warn('bff', { domain, reason: 'upstream', status: upstream.status })
      return unavailable(domain)
    }
    const response = await input.relay(upstream)
    if (signal.aborted) {
      await cancelBody(response)
      signal.throwIfAborted()
    }
    return response
  } catch {
    const reason = request.signal.aborted ? 'aborted' : signal.aborted ? 'timeout' : 'transport'
    console.warn('bff', { domain, reason })
    return unavailable(domain, request.signal.aborted)
  }
}
