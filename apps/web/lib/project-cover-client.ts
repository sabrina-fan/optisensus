import { deliveryBasePath } from './delivery-model.ts'
import { asRecord, readJsonRecord } from './identity-client.ts'
import type { WorkbenchKind } from './workbench-model.ts'

export function coverPath(workspaceId: string, workbench: WorkbenchKind, projectId: string) {
  return deliveryBasePath(workspaceId, workbench, projectId) + '/cover'
}

export type Preview = { src: string; expires: number }
export type Status = '加载预览' | '暂无成品图' | '预览已过期' | '预览不可用' | '预览无权限'

export async function requestCover(url: string, signal: AbortSignal): Promise<Preview | Status> {
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    })
    if (response.status === 401 || response.status === 403) return '预览无权限'
    if (!response.ok) return '预览不可用'
    return await parseCover(response)
  } catch {
    return '预览不可用'
  }
}

async function parseCover(response: Response): Promise<Preview | Status> {
  const body = await readJsonRecord(response)
  const cover = asRecord(body?.cover)
  if (body?.status !== 'ok' || !cover) return '预览不可用'
  if (cover.state === 'empty') return '暂无成品图'
  if (cover.state === 'expired') return '预览已过期'
  if (cover.state !== 'ready') return '预览不可用'
  return preview(cover)
}

function preview({ jpeg, expiresAt }: Record<string, unknown>): Preview | Status {
  if (typeof jpeg !== 'string' || jpeg.length > 160000 || !/^\/9j\/[A-Za-z0-9+/]+=*$/u.test(jpeg))
    return '预览不可用'
  const expires = typeof expiresAt === 'string' ? Date.parse(expiresAt) : NaN
  return expires > Date.now() ? { src: 'data:image/jpeg;base64,' + jpeg, expires } : '预览已过期'
}
