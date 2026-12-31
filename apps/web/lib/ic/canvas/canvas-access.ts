import { readActor } from '../../workspace-client.ts'
import { asRecord, readJsonRecord, type JsonRecord } from '../../identity-client.ts'
import type { WorkbenchDetail } from '../../workbench-model.ts'
import type { CanvasWorkspaceOption } from './canvas-archive-model.ts'

export async function checkCanvas(
  workspace: CanvasWorkspaceOption,
  signal: AbortSignal,
): Promise<'offline' | 'active' | 'changed'> {
  const url = '/api/workbench/workspaces/' + encodeURIComponent(workspace.id) + '/workbenches/ic/projects'
  const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal })
  if (response.status >= 500) return 'offline'
  const scope = response.ok ? await readJsonRecord(response) : undefined
  return sameGrant(workspace, scope) ? 'active' : 'changed'
}

function sameGrant(workspace: CanvasWorkspaceOption, scope: Record<string, unknown> | undefined) {
  const detail = workspace.detail
  if (!detail || scope?.status !== 'ok' || asRecord(scope.workspace)?.id !== workspace.id) return false
  const fields = [
    'workbench',
    'entitlementId',
    'role',
    'canWrite',
    'canConfigure',
    'canManageMembers',
  ] as const
  return fields.every((field) => scope[field] === detail[field])
}

async function sourceRead(url: string, signal: AbortSignal) {
  const response = await fetch(url, { cache: 'no-store', signal })
  if ([401, 403, 404].includes(response.status)) return null
  if (!response.ok) throw new Error('无法核对权限')
  return readJsonRecord(response)
}

export async function sourceActor(detail: WorkbenchDetail, signal: AbortSignal, retained: boolean) {
  const base = '/api/workbench/workspaces/' + encodeURIComponent(detail.workspace.id)
  const scope = await sourceRead(base + '/workbenches/ic/projects', signal)
  if (!matchesAccess(scope, detail)) return null
  // 已访问的面板含本地输入。项目回执可能在撤权后才抵达，重新挂回前核对当前授权和身份。
  if (retained && !(await currentGrant(detail, signal))) return null
  const actor = await readActor(signal)
  if (!actor.ok && ![401, 403, 404].includes(actor.status)) throw new Error('无法核对权限')
  return actor.id ?? null
}

async function currentGrant(detail: WorkbenchDetail, signal: AbortSignal) {
  const spaces = (await sourceRead('/api/workbench/workbenches', signal))?.workspaces
  const space = Array.isArray(spaces) && spaces.map(asRecord).find((item) => item?.id === detail.workspace.id)
  const entries = space && space.workbenches
  return (
    Array.isArray(entries) &&
    entries.map(asRecord).some((item) => item?.workbench === 'ic' && matchesGrant(item, detail))
  )
}

function matchesAccess(scope: JsonRecord | null | undefined, detail: WorkbenchDetail) {
  return (
    scope?.status === 'ok' &&
    asRecord(scope.workspace)?.id === detail.workspace.id &&
    matchesGrant(scope, detail)
  )
}
function matchesGrant(scope: JsonRecord, detail: WorkbenchDetail) {
  return (
    scope.entitlementId === detail.entitlementId &&
    scope.role === detail.role &&
    scope.canWrite === detail.canWrite &&
    scope.canConfigure === detail.canConfigure
  )
}
