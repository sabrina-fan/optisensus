import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import type { WorkbenchKind } from './workbench-model.ts'
import type { CatalogResult } from './asset-catalog-types.ts'
export async function request<T>(
  path: string,
  signal: AbortSignal,
  parse: (body: JsonRecord) => T | undefined,
  input?: unknown,
): Promise<CatalogResult<T>> {
  try {
    const response = await fetch(path, {
      method: input ? 'POST' : 'GET',
      ...(input ? { body: JSON.stringify(input), headers: { 'Content-Type': 'application/json' } } : {}),
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    })
    const body = await readJsonRecord(response)
    if (!response.ok)
      return {
        ok: false,
        message: safeErrorMessage(body, '素材读取失败，请重试'),
        ...(typeof body?.code === 'string' ? { code: body.code } : {}),
      }
    const data = body?.status === 'ok' ? parse(body) : undefined
    if (data !== undefined) return { ok: true, data }
    return { ok: false, message: '素材信息不完整，请重试' }
  } catch {
    return { ok: false, message: '暂时无法连接素材库，请重试' }
  }
}
export function catalogPath(workspaceId: string, workbench: WorkbenchKind) {
  return (
    '/api/workbench/workspaces/' +
    encodeURIComponent(workspaceId) +
    '/workbenches/' +
    encodeURIComponent(workbench) +
    '/asset-catalog'
  )
}
