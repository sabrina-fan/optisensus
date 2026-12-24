import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { ApiResponse } from './identity-http-client.mts'

const hiddenFields = [
  'ownerNamespace',
  'owner_namespace',
  'workspaceId',
  'workspace_id',
  'workbench',
  'createdByUserId',
  'created_by_user_id',
]

export function assertPromptFailure(
  response: ApiResponse,
  status: number,
  code: string,
  forbiddenTexts: readonly string[] = [],
): void {
  assert.equal(response.status, status)
  const body = response.body as { code?: unknown; message?: unknown }
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'])
  for (const text of forbiddenTexts) assert.ok(!response.text.includes(text))
}

export function assertPromptNoLeak(response: ApiResponse, secrets: readonly string[] = []): void {
  for (const field of hiddenFields) {
    assert.ok(!response.text.includes(field), `响应不得包含内部字段 ${field}`)
  }
  for (const secret of secrets) {
    assert.ok(!response.text.includes(secret), `响应不得泄露 ${secret}`)
  }
}

export function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const record = value as Record<string, unknown>
  const entries = Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
  return `{${entries.join(',')}}`
}

export function parametersSha256(parameters: unknown): string {
  return sha256Text(canonicalJson(parameters))
}
