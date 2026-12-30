import { createHash } from 'node:crypto'
import { parseProjectNameBody, type ParsedValue } from './access-policy.js'
import type { EntitlementRecord } from './access-records.js'

type ProjectCreation = { name: string; intent?: { id: string; nameHash: string } }

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function parseProjectCreation(
  body: unknown,
  scope: { userId: string; entitlement: EntitlementRecord },
): ParsedValue<ProjectCreation> {
  if (typeof body !== 'object' || body === null || Array.isArray(body) || !('idempotencyKey' in body)) {
    const parsed = parseProjectNameBody(body)
    return parsed.ok ? { ok: true, value: { name: parsed.value } } : parsed
  }
  const { idempotencyKey, ...fields } = body
  const parsed = parseProjectNameBody(fields)
  if (!parsed.ok) return parsed
  if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{16,96}$/u.test(idempotencyKey)) {
    return { ok: false, tampered: false }
  }
  const { workspaceId, id, ownerNamespace, workbench } = scope.entitlement
  const intentId = digest(
    JSON.stringify([scope.userId, workspaceId, id, ownerNamespace, workbench, idempotencyKey]),
  )
  return { ok: true, value: { name: parsed.value, intent: { id: intentId, nameHash: digest(parsed.value) } } }
}
