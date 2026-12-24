import { EXTENSION_PERMISSIONS } from '@optisensus/extensions'
import { canWriteRole, type WorkspaceRole } from '../access-policy.ts'

const WRITER_PERMISSIONS: readonly string[] = Object.freeze(Object.values(EXTENSION_PERMISSIONS))
const NO_PERMISSIONS: readonly string[] = Object.freeze([])

export function extensionPermissionsForRole(role: WorkspaceRole): readonly string[] {
  return canWriteRole(role) ? WRITER_PERMISSIONS : NO_PERMISSIONS
}
