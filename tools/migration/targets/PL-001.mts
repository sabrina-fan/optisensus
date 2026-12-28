import type { WorkbenchRole } from '../../../apps/api/src/access-policy.ts'
import { jsonObject, runAdapter } from '../adapter.mts'

const { AccessGuard } = await import('../../../apps/api/src/access-guard.ts')
const { AccessError, canWriteRole, isWorkbenchRole } = await import('../../../apps/api/src/access-policy.ts')
const guard = new AccessGuard()
type Input = { role: WorkbenchRole } | { body: unknown }
const identityFields = [
  'actorId',
  'userId',
  'workspaceId',
  'ownerNamespace',
  'projectId',
  'tenantId',
  'clientId',
  'environment',
  'workbench',
  'namespace',
]
function parseRoleBody(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false as const, tampered: false }
  const record = body as Record<string, unknown>
  const names = Object.keys(record)
  const extra = names.filter((name) => name !== 'role')
  if (extra.length > 0)
    return { ok: false as const, tampered: extra.some((name) => identityFields.includes(name)) }
  if (!('role' in record) || !isWorkbenchRole(record.role)) return { ok: false as const, tampered: false }
  return { ok: true as const, value: record.role }
}
const managers: Record<WorkbenchRole, readonly WorkbenchRole[]> = {
  admin: ['member', 'viewer'],
  member: [],
  viewer: [],
}

function handleBody(body: unknown, denials: unknown[]) {
  const parsed = parseRoleBody(body)
  if (!parsed.ok) {
    const extra = parsed.tampered
    guard.deny(
      'update_member_role',
      extra ? 'identity_tampering' : 'invalid_input',
      {},
      { code: 'INVALID_INPUT', message: '请求参数不合法', status: 400 },
    )
  }
  return { role: parsed.value, denials }
}

function handleRole(role: WorkbenchRole, denials: unknown[]) {
  const membership = { id: 'm1', workspaceId: 'w1', userId: 'u1', role }
  guard.requireManager(membership, 'invite_member', {})
  return { write: canWriteRole(role), manager: true, denials }
}

await runAdapter((input: Input | { actor: WorkbenchRole }) => {
  if ('actor' in input)
    return (['admin', 'member', 'viewer'] as const).map((target) => managers[input.actor].includes(target))
  const denials: unknown[] = []
  const log = console.log
  console.log = (line: string) => {
    const { action, reason, outcome } = jsonObject(line)
    denials.push({ action, reason, outcome })
  }
  try {
    if ('body' in input) return handleBody(input.body, denials)
    return handleRole(input.role, denials)
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
    const failure = { status: error.status, code: error.code, denials }
    if ('body' in input && error.code === 'INVALID_INPUT') return failure
    if ('role' in input && error.code === 'ROLE_FORBIDDEN') {
      return { ...failure, write: canWriteRole(input.role), manager: false }
    }
    throw error
  } finally {
    console.log = log
  }
})
