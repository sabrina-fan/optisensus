import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { ModelHarness } from './mp-005-harness.mts'
import { harnessAdminRequest } from './platform-admin-http.mts'

export type LogEntry = Record<string, unknown>

export function entriesOf(target: ModelHarness): LogEntry[] {
  return target
    .output()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{'))
    .flatMap((line) => {
      try {
        const parsed: unknown = JSON.parse(line)
        return typeof parsed === 'object' && parsed !== null ? [parsed as LogEntry] : []
      } catch {
        return []
      }
    })
}

export async function waitForAudit(
  target: ModelHarness,
  predicate: (entry: LogEntry) => boolean,
): Promise<LogEntry[]> {
  const deadline = Date.now() + 5_000
  let last: LogEntry[] = []
  while (Date.now() < deadline) {
    last = entriesOf(target).filter(
      (entry) => entry.event === 'platform.audit' || entry.event === 'models.audit',
    )
    if (last.some(predicate)) return last
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`等待审计日志超时: ${JSON.stringify(last.slice(-6))}`)
}

export async function signInForTest(
  target: ModelHarness,
  email: string,
  password: string,
): Promise<{ status: number; cookie: string; mustChangePassword?: boolean }> {
  const response = await target.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password },
  })
  const body = response.body as { user?: { mustChangePassword?: boolean } } | undefined
  if (response.status !== 200) return { status: response.status, cookie: '' }
  const cookies = response.headers.getSetCookie()
  const cookie = (
    cookies.find((v) => v.startsWith('better-auth.session_token=')) ??
    cookies.find((v) => v.startsWith('__Secure-better-auth.session_token='))
  )?.split(';', 1)[0]
  assert.ok(cookie)
  return { status: 200, cookie, mustChangePassword: body?.user?.mustChangePassword === true }
}

export async function createSignedInAccount(
  target: ModelHarness,
  email: string,
  initial: string,
  changed: string,
): Promise<string> {
  const created = await harnessAdminRequest(target, '/v1/admin/users', {
    method: 'POST',
    body: { email, name: '合成员工', password: initial },
  })
  assert.equal(created.status, 201, created.text)
  const first = await signInForTest(target, email, initial)
  assert.equal(first.status, 200)
  assert.equal(first.mustChangePassword, true)
  const changedResponse = await target.request('/api/auth/change-password', {
    method: 'POST',
    cookie: first.cookie,
    body: { currentPassword: initial, newPassword: changed },
  })
  assert.equal(changedResponse.status, 200, changedResponse.text)
  const second = await signInForTest(target, email, changed)
  assert.equal(second.status, 200)
  return second.cookie
}

export function assertForbidden(response: ApiResponse, code: string, secrets: readonly string[]): void {
  assert.equal(response.status, 403, response.text)
  assert.deepEqual(Object.keys(response.body as object).sort(), ['code', 'message'])
  assert.equal((response.body as { code: string }).code, code)
  for (const secret of secrets) assert.ok(!response.text.includes(secret))
}

export function findAudit(
  entries: LogEntry[],
  predicate: (entry: LogEntry) => boolean,
): LogEntry | undefined {
  return entries.find(predicate)
}
