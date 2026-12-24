import { randomBytes } from 'node:crypto'
import { ROLE_NAMES, type RolePasswords } from '../src/roles.mts'

function randomPassword(): string {
  return randomBytes(24).toString('hex')
}

export function createRolePasswords(): RolePasswords {
  const entries = ROLE_NAMES.map((role) => [role, randomPassword()] as const)
  return Object.fromEntries(entries) as Record<(typeof ROLE_NAMES)[number], string>
}
