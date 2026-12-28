import type { WorkbenchRole } from '../../apps/api/src/access-policy.ts'

export type SampleRole = WorkbenchRole | 'owner'

// SH-ROLES 确认过的单台日常职责。真实迁移必须先确认开通和授权。
export function workbenchRole(role: SampleRole): WorkbenchRole {
  return role === 'owner' ? 'admin' : role
}
