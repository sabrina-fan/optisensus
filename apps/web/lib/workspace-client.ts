import type { WorkbenchKind } from './workbench-model.ts'

export function readSession(signal?: AbortSignal, read: typeof fetch = fetch) {
  const timeout = AbortSignal.timeout(5000)
  return read('/api/workbench', {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    headers: { Accept: 'application/json' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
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

export function createProject(workspaceId: string, workbench: WorkbenchKind, name: string) {
  const url =
    '/api/workbench/workspaces/' + encodeURIComponent(workspaceId) + '/workbenches/' + workbench + '/projects'
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  })
}
