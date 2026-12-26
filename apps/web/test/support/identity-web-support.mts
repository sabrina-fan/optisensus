import { randomUUID, sign } from 'node:crypto'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import {
  adminToken,
  changedPassword,
  email,
  identity,
  initialPassword,
  keyPair,
  otherKeyPair,
  privatePem,
  resetPassword,
  screenshotDir,
  sessionSecret,
  type ResetRequestView,
} from './identity-fixtures.mts'
import { ensurePlatformAdminSession } from './platform-admin-web.ts'

export type AdminResponse = {
  status: number
  body: Record<string, unknown>
}

export async function adminRequest(
  apiBase: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<AdminResponse> {
  const hasBody = body !== undefined
  const session = await ensurePlatformAdminSession(apiBase)
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      Cookie: session.cookie,
      Accept: 'application/json',
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(hasBody ? { body: JSON.stringify(body) } : {}),
  })
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>
  return { status: response.status, body: payload }
}

export async function screenshot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

export async function blockExternal(
  page: Page,
  allowedOrigin: string,
  blocked: string[],
  extraAllowedOrigins: readonly string[] = [],
): Promise<void> {
  const context = page.context()
  await context.route('**/*', (route) => {
    const origin = new URL(route.request().url()).origin
    if (origin === allowedOrigin || extraAllowedOrigins.includes(origin)) return route.continue()
    blocked.push(route.request().url())
    return route.abort('blockedbyclient')
  })
  await context.routeWebSocket(/^wss?:/i, async (socket) => {
    blocked.push(socket.url())
    await socket.close()
  })
}

export async function assertNoSecretText(text: string): Promise<void> {
  for (const forbidden of [
    'PRIVATE KEY',
    privatePem.trim().split('\n')[1] ?? 'undefined-pem-line',
    adminToken,
    sessionSecret,
    initialPassword,
    changedPassword,
    resetPassword,
  ]) {
    expect(text, '敏感内容不得出现在前端').not.toContain(forbidden)
  }
}

function makeServiceToken(
  claims: Record<string, unknown>,
  key: typeof keyPair.privateKey = keyPair.privateKey,
  keyId: string = identity.keyId,
): string {
  const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid: keyId }), 'utf8').toString(
    'base64url',
  )
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')
  const input = `${header}.${payload}`
  return `${input}.${sign(null, Buffer.from(input, 'utf8'), key).toString('base64url')}`
}

export async function listPendingRequests(apiBase: string): Promise<ResetRequestView[]> {
  const listed = await adminRequest(apiBase, 'GET', '/v1/admin/password-reset-requests')
  expect(listed.status).toBe(200)
  const requests = (listed.body.requests as ResetRequestView[]).filter(
    (request) => request.email === email && request.status === 'pending',
  )
  expect(requests.length).toBeGreaterThan(0)
  return requests
}

type BoundaryFailureCase = {
  name: string
  headers: Record<string, string>
  token?: string
}

function boundaryCases(
  now: number,
  base: Record<string, unknown>,
  validToken: string,
): BoundaryFailureCase[] {
  return [
    {
      name: 'cookie-only',
      headers: { Cookie: `better-auth.session_token=${validToken}` },
      token: validToken,
    },
    {
      name: 'expired',
      headers: {
        Authorization: `Bearer ${makeServiceToken({ ...base, iat: now - 31, exp: now - 1, jti: `exp-${randomUUID()}` })}`,
      },
    },
    {
      name: 'wrong-audience',
      headers: {
        Authorization: `Bearer ${makeServiceToken({ ...base, aud: 'wrong-audience', jti: `aud-${randomUUID()}` })}`,
      },
    },
    {
      name: 'wrong-signature',
      headers: {
        Authorization: `Bearer ${makeServiceToken({ ...base, jti: `sig-${randomUUID()}` }, otherKeyPair.privateKey)}`,
      },
    },
  ]
}

async function assertBoundaryRejected(platformUrl: string, testCase: BoundaryFailureCase): Promise<void> {
  const response = await fetch(`${platformUrl}/v1/identity/probe`, {
    headers: testCase.headers,
  })
  expect(response.status, testCase.name).toBe(401)
  const body = await response.text()
  if (testCase.token) expect(body).not.toContain(testCase.token)
}

export async function verifyPlatformTokenBoundary(platformUrl: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  const base = {
    iss: identity.issuer,
    aud: identity.audience,
    clientId: identity.clientId,
    ...(identity.environment === undefined ? {} : { environment: identity.environment }),
    tenantId: identity.tenantId,
    ownerNamespace: identity.ownerNamespace,
    scope: identity.scope,
    iat: now,
    exp: now + 30,
    jti: `boundary-${randomUUID()}`,
  }
  const validToken = makeServiceToken(base)
  const valid = await fetch(`${platformUrl}/v1/identity/probe`, {
    headers: {
      Authorization: `Bearer ${validToken}`,
      'X-Trace-Id': '11111111-1111-4111-8111-111111111111',
    },
  })
  expect(valid.status).toBe(200)
  const validBody = (await valid.json()) as Record<string, unknown>
  expect(validBody).toMatchObject({
    status: 'ok',
    service: 'platform-api',
    subject: {
      issuer: identity.issuer,
      audience: identity.audience,
      clientId: identity.clientId,
      tenantId: identity.tenantId,
      ownerNamespace: identity.ownerNamespace,
      scope: identity.scope,
    },
  })
  expect(typeof validBody.jti).toBe('string')
  expect(JSON.stringify(validBody)).not.toContain(validToken)
  expect(validBody).not.toHaveProperty('token')
  expect(validBody).not.toHaveProperty('privateKey')
  for (const testCase of boundaryCases(now, base, validToken)) {
    await assertBoundaryRejected(platformUrl, testCase)
  }
}
