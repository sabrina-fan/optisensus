import { asRecord, readJsonRecord } from './identity-client.ts'
import type { WorkbenchKind } from './workbench-model.ts'

function readSnapshot(url: string, signal?: AbortSignal, read: typeof fetch = fetch) {
  const timeout = AbortSignal.timeout(5000)
  return read(url, {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    headers: { Accept: 'application/json' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
}

// 每次重新读取，账号切换或撤权后不能复用上一次识别结果。
export async function readActor(signal?: AbortSignal) {
  const response = await readSnapshot('/api/auth/get-session', signal)
  const payload = await readJsonRecord(response)
  const id = asRecord(payload?.user)?.id
  return {
    status: response.status,
    ok: response.ok,
    id: response.ok && typeof id === 'string' && id.trim() ? id : undefined,
    error: response.ok ? undefined : { code: payload?.code, message: payload?.message },
  }
}

export function readSession(signal?: AbortSignal, read?: typeof fetch) {
  return readSnapshot('/api/workbench', signal, read)
}

export function workbenchProjectsPath(workspaceId: string, workbench: WorkbenchKind) {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${encodeURIComponent(workbench)}/projects`
}

export function readWorkbenchDetail(
  workspaceId: string,
  workbench: WorkbenchKind,
  signal?: AbortSignal,
  read?: typeof fetch,
) {
  return readSnapshot(workbenchProjectsPath(workspaceId, workbench), signal, read)
}

export function listWorkspaces(signal: AbortSignal) {
  return fetch('/api/workbench/workbenches', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  })
}

export async function createProject(
  workspaceId: string,
  workbench: WorkbenchKind,
  name: string,
  idempotencyKey?: string,
) {
  if (
    idempotencyKey !== undefined &&
    (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{16,96}$/u.test(idempotencyKey))
  ) {
    throw new TypeError('项目创建幂等键须为 16 至 96 位 ASCII 字母、数字、下划线或连字符。')
  }
  return fetch(workbenchProjectsPath(workspaceId, workbench), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, idempotencyKey }),
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  })
}
