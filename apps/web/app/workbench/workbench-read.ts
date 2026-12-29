import { cache } from 'react'
import { readJsonRecord, type JsonRecord } from '../../lib/identity-client.ts'

export type WorkbenchRead =
  | { kind: 'response'; status: number; payload: JsonRecord | undefined; timedOut: boolean }
  | { kind: 'transport'; error: unknown; timedOut: boolean }

async function read(baseUrl: string, cookie: string, path: string): Promise<WorkbenchRead> {
  const timeout = AbortSignal.timeout(5000)
  try {
    const response = await fetch(baseUrl + path, {
      method: 'GET',
      headers: { Accept: 'application/json', Cookie: cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: timeout,
    })
    const payload = await readJsonRecord(response)
    return { kind: 'response', status: response.status, payload, timedOut: timeout.aborted }
  } catch (error) {
    return { kind: 'transport', error, timedOut: timeout.aborted }
  }
}

// React 只在当前服务端渲染内共享已解析的响应，各入口独立校验身份。
export const readWorkbenchIdentity = cache((baseUrl: string, cookie: string) =>
  read(baseUrl, cookie, '/v1/workbench'),
)

export function readWorkbenchList(baseUrl: string, cookie: string) {
  return read(baseUrl, cookie, '/v1/workbench/workbenches')
}
