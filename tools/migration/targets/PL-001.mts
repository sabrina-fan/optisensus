import { grantMatrix, scope } from '../role-assignment.mts'
import { workbenchRole, type SampleRole } from '../sample-role.mts'
import { jsonObject, runAdapter } from '../adapter.mts'

const { AccessGuard } = await import('../../../apps/api/src/access-guard.ts')
const { AccessError, canWriteRole } = await import('../../../apps/api/src/access-policy.ts')
const { assignment } = await import('../../../apps/api/src/access-roles.ts')
const guard = new AccessGuard()
type Input = { role: SampleRole } | { body: unknown }
function handleBody(body: unknown, denials: unknown[]) {
  try {
    const { role } = assignment(body && typeof body === 'object' ? { ...scope, ...body } : body)
    return { role, denials }
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
    return guard.deny('update_member_role', error.reason, {}, error)
  }
}

function handleRole(sample: SampleRole, denials: unknown[]) {
  const role = workbenchRole(sample)
  const membership = { id: 'm1', workspaceId: 'w1', userId: 'u1', role }
  guard.requireManager(membership, 'invite_member', {})
  return { write: canWriteRole(role), manager: true, denials }
}

await runAdapter((input: Input | { actor: SampleRole }) => {
  if ('actor' in input) return grantMatrix(input.actor)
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
      return { ...failure, write: canWriteRole(workbenchRole(input.role)), manager: false }
    }
    throw error
  } finally {
    console.log = log
  }
})
