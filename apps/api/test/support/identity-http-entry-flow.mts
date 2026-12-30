import assert from 'node:assert/strict'
import { signedSessionParts, tamperedSession, type Session } from './identity-http-client.mts'
import {
  assertStoredAccountAbsent,
  assertStoredCredentialHash,
  assertStoredEmailInUse,
  assertStoredSessions,
  readStoredCredential,
} from '../../../../infrastructure/database/support/auth-evidence.mts'
import { seedWorkspaceMembership } from '../../../../infrastructure/database/support/workspace-fixtures.mts'
import { initialPassword, nextPassword, type FlowContext } from './identity-http-fixtures.mts'
import { flowAdminRequest, BOOTSTRAP_TOKEN_HEADER } from './platform-admin-http.mts'

const ownerEmail = 'test-ic-owner@example.test'

export async function verifyPublicEntryClosed(ctx: FlowContext): Promise<void> {
  const health = await ctx.client.request('/health')
  assert.equal(health.status, 200)
  for (const path of ['/api/auth/sign-up/email', '/api/auth/sign-up']) {
    const signUp = await ctx.client.request(path, {
      method: 'POST',
      body: { email: 'public@example.test', password: 'public-Synthetic-2026!' },
    })
    assert.equal(signUp.status, 403)
    assert.equal((signUp.body as { code?: string }).code, 'SIGN_UP_DISABLED')
  }
  await assertStoredAccountAbsent(ctx.authUrl, 'public@example.test')
}

export async function verifyAdminGate(ctx: FlowContext): Promise<void> {
  const unauthorizedAdmin = await ctx.client.request('/v1/admin/users', {
    method: 'POST',
    body: { email: ownerEmail, password: initialPassword },
  })
  assert.equal(unauthorizedAdmin.status, 401)
  const wrongAdmin = await ctx.client.request('/v1/admin/users', {
    method: 'POST',
    admin: 'wrong-admin-token',
    body: { email: ownerEmail, password: initialPassword },
  })
  assert.equal(wrongAdmin.status, 401)
  const legacyStaticToken = await ctx.client.request('/v1/admin/users', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${ctx.adminToken}`,
      'x-optisensus-admin-token': ctx.adminToken,
    },
    body: { email: ownerEmail, password: initialPassword },
  })
  assert.equal(legacyStaticToken.status, 401, '静态管理员令牌不得作为长期管理员入口')
  const legacyWorkspace = await ctx.client.request('/v1/admin/workspaces', {
    method: 'POST',
    headers: { authorization: `Bearer ${ctx.adminToken}` },
    body: { name: '静态令牌工作空间', ownerEmail },
  })
  assert.equal(legacyWorkspace.status, 404, '已删除的空间创建入口不得恢复')
  const roleSpace = await ctx.client.request('/v1/admin/role-spaces', {
    method: 'POST',
    headers: { authorization: `Bearer ${ctx.adminToken}` },
    body: { name: '静态令牌工作空间' },
  })
  assert.equal(roleSpace.status, 401, '静态令牌不得创建工作空间')
  const wrongBootstrap = await ctx.client.request('/v1/admin/bootstrap', {
    method: 'POST',
    headers: { [BOOTSTRAP_TOKEN_HEADER]: 'wrong-bootstrap-token-2026-synthetic' },
    body: { email: 'wrong-bootstrap@example.test', password: initialPassword },
  })
  assert.equal(wrongBootstrap.status, 401)
  assert.equal((wrongBootstrap.body as { code?: string }).code, 'ADMIN_BOOTSTRAP_UNAUTHORIZED')
}

export async function createFirstAccount(ctx: FlowContext): Promise<void> {
  const created = await flowAdminRequest(ctx, '/v1/admin/users', {
    method: 'POST',
    body: { email: ownerEmail, name: '合成所有者', password: initialPassword },
  })
  assert.equal(created.status, 201)
  const createdUser = (created.body as { user: { id: string; email: string; mustChangePassword: boolean } })
    .user
  assert.equal(createdUser.email, ownerEmail)
  assert.equal(createdUser.mustChangePassword, true)
  assert.ok(!created.text.includes(initialPassword))
  await seedWorkspaceMembership(ctx.identityUrl, {
    id: 'membership-http-test-owner',
    workspaceId: 'workspace-http',
    userId: createdUser.id,
    grants: {
      'entitlement-http-ic': 'admin',
      'entitlement-http-cy': 'admin',
      'entitlement-http-jm': 'admin',
    },
  })
  const stored = await readStoredCredential(ctx.authUrl, ownerEmail, true)
  assert.equal(stored.userId, createdUser.id)
  assert.equal(stored.sessionTokens.length, 0)
  assert.ok(!stored.passwordHash.includes(initialPassword), 'Better Auth 哈希不得包含明文口令')

  const duplicate = await flowAdminRequest(ctx, '/v1/admin/users', {
    method: 'POST',
    body: { email: ownerEmail, password: initialPassword },
  })
  assert.equal(duplicate.status, 409)
  await assertStoredEmailInUse(ctx.authUrl, ownerEmail)
}

type SignInBody = {
  user: { mustChangePassword: boolean }
  session: { expiresAt: string }
}

export async function signInFirstAccount(ctx: FlowContext): Promise<Session> {
  const wrongPassword = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: ownerEmail, password: 'wrong-Synthetic-2026!' },
  })
  assert.equal(wrongPassword.status, 401)
  assert.equal((wrongPassword.body as { code?: string }).code, 'INVALID_CREDENTIALS')

  const signedIn = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: ownerEmail, password: initialPassword },
  })
  assert.equal(signedIn.status, 200)
  assert.ok(!signedIn.text.includes(initialPassword))
  assert.ok(!signedIn.text.includes('"token"'))
  const body = signedIn.body as SignInBody
  assert.equal(body.user.mustChangePassword, true)
  const session = ctx.client.sessionFrom(signedIn)
  const parts = signedSessionParts(session.value)
  assert.notEqual(parts.signed, parts.token)
  const stored = await assertStoredSessions(ctx.authUrl, ownerEmail, true, 1)
  assert.equal(stored.sessionTokens[0], parts.token, 'Cookie 签名令牌应绑定 auth.session 行')
  const row = stored.sessionRows[0]!
  assert.equal(row.userId, stored.userId)
  assert.ok(row.expiresAt instanceof Date)
  assert.equal(row.expiresAt.toISOString(), body.session.expiresAt)
  return session
}

async function verifyTamperedCookieRejected(ctx: FlowContext, session: Session): Promise<void> {
  const tampered = tamperedSession(session.cookie)
  const forgedSession = await ctx.client.request('/api/auth/get-session', { cookie: tampered })
  assert.equal(forgedSession.status, 200)
  assert.equal(forgedSession.body, null, '篡改 Better Auth 签名 Cookie 必须被拒绝')
  const forgedWorkbench = await ctx.client.request('/v1/workbench', { cookie: tampered })
  assert.equal(forgedWorkbench.status, 401)
  const stillValid = await ctx.client.request('/api/auth/get-session', { cookie: session.cookie })
  assert.equal(stillValid.status, 200)
  assert.equal((stillValid.body as { user: { mustChangePassword: boolean } }).user.mustChangePassword, true)
}

export async function verifyInitialPasswordGate(ctx: FlowContext, firstSession: Session): Promise<void> {
  const sessionBefore = await ctx.client.request('/api/auth/get-session', {
    cookie: firstSession.cookie,
  })
  assert.equal(sessionBefore.status, 200)
  assert.equal(
    (sessionBefore.body as { user: { mustChangePassword: boolean } }).user.mustChangePassword,
    true,
  )
  await verifyTamperedCookieRejected(ctx, firstSession)

  const blocked = await ctx.client.request('/v1/workbench', { cookie: firstSession.cookie })
  assert.equal(blocked.status, 403)
  assert.equal((blocked.body as { code?: string }).code, 'PASSWORD_CHANGE_REQUIRED')
  const blockedProbe = await ctx.client.request('/v1/workbench/platform-probe', {
    cookie: firstSession.cookie,
  })
  assert.equal(blockedProbe.status, 403)
  assert.equal(ctx.probes.length, 0)

  const unauthenticatedWorkbench = await ctx.client.request('/v1/workbench')
  assert.equal(unauthenticatedWorkbench.status, 401)
  const unauthenticatedProbe = await ctx.client.request('/v1/workbench/platform-probe')
  assert.equal(unauthenticatedProbe.status, 401)
}

export async function changeFirstPassword(ctx: FlowContext, firstSession: Session): Promise<void> {
  const before = await readStoredCredential(ctx.authUrl, ownerEmail, true)
  const wrongCurrent = await ctx.client.request('/api/auth/change-password', {
    method: 'POST',
    cookie: firstSession.cookie,
    body: { currentPassword: 'wrong-current-Synthetic-2026!', newPassword: nextPassword },
  })
  assert.equal(wrongCurrent.status, 400)
  assert.equal((wrongCurrent.body as { code?: string }).code, 'INVALID_CURRENT_PASSWORD')

  const changed = await ctx.client.request('/api/auth/change-password', {
    method: 'POST',
    cookie: firstSession.cookie,
    body: { currentPassword: initialPassword, newPassword: nextPassword },
  })
  assert.equal(changed.status, 200)
  assert.equal(changed.body && (changed.body as { requireSignIn: boolean }).requireSignIn, true)
  const setCookies = changed.headers.getSetCookie()
  assert.ok(
    setCookies.some(
      (value) => value.startsWith('better-auth.session_token=;') && value.includes('Max-Age=0'),
    ),
  )
  assert.ok(setCookies.some((value) => value.startsWith('better-auth.session_data=;')))
  assert.ok(
    setCookies.some(
      (value) => value.startsWith('better-auth.dont_remember=;') && value.includes('Max-Age=0'),
    ),
  )
  assert.ok(!changed.text.includes(nextPassword))
  const newHash = await assertStoredCredentialHash(ctx.authUrl, ownerEmail, before.passwordHash)
  assert.match(newHash, /^[0-9a-f]{32}:[0-9a-f]{128}$/u)
  await assertStoredSessions(ctx.authUrl, ownerEmail, false, 0)
}

export async function verifyFirstSessionInvalidated(ctx: FlowContext, firstSession: Session): Promise<void> {
  const staleSession = await ctx.client.request('/api/auth/get-session', {
    cookie: firstSession.cookie,
  })
  assert.equal(staleSession.status, 200)
  assert.equal(staleSession.body, null)
  const staleWorkbench = await ctx.client.request('/v1/workbench', {
    cookie: firstSession.cookie,
  })
  assert.equal(staleWorkbench.status, 401)
  const oldPasswordSignIn = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: ownerEmail, password: initialPassword },
  })
  assert.equal(oldPasswordSignIn.status, 401)
}

export async function signInChangedAccount(ctx: FlowContext): Promise<Session> {
  const secondSignIn = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: ownerEmail, password: nextPassword },
  })
  assert.equal(secondSignIn.status, 200)
  const secondSession = ctx.client.sessionFrom(secondSignIn)
  const parts = signedSessionParts(secondSession.value)
  const stored = await assertStoredSessions(ctx.authUrl, ownerEmail, false, 1)
  assert.equal(stored.sessionTokens[0], parts.token)
  const workbench = await ctx.client.request('/v1/workbench', {
    cookie: secondSession.cookie,
  })
  assert.equal(workbench.status, 200)
  const workbenchBody = workbench.body as {
    status: string
    user: { email: string; mustChangePassword: boolean }
    entry: { id: string; protected: boolean }
  }
  assert.equal(workbenchBody.status, 'ok')
  assert.equal(workbenchBody.user.email, ownerEmail)
  assert.equal(workbenchBody.user.mustChangePassword, false)
  assert.deepEqual(workbenchBody.entry, { id: 'identity-test-entry', protected: true })
  return secondSession
}

export async function verifyServiceProbe(ctx: FlowContext, secondSession: Session): Promise<void> {
  const endpoint = '/v1/workbench/admin/platform-probe'
  assert.equal((await ctx.client.request(endpoint)).status, 401)
  const denied = await ctx.client.request(endpoint, { cookie: secondSession.cookie })
  assert.equal(denied.status, 403)
  assert.equal((await flowAdminRequest(ctx, '/v1/workbench/platform-probe')).status, 403)
  assert.equal(ctx.probes.length, 0)
  const probe = await ctx.client.request('/v1/workbench/platform-probe', {
    cookie: secondSession.cookie,
  })
  assert.equal(probe.status, 200)
  const probeBody = probe.body as {
    status: string
    traceId: string
    probe: { service: string; subject: Record<string, string>; jti: string }
  }
  assert.equal(probeBody.status, 'ok')
  assert.match(probeBody.traceId, /^[0-9a-f-]{36}$/i)
  assert.equal(probeBody.probe.service, 'platform-api')
  assert.deepEqual(probeBody.probe.subject, {
    issuer: ctx.identity.issuer,
    audience: ctx.identity.audience,
    clientId: ctx.identity.clientId,
    tenantId: ctx.identity.tenantId,
    ownerNamespace: ctx.identity.ownerNamespace,
    scope: ctx.identity.scope,
  })
  assert.equal(ctx.probes.length, 1)
  const observed = ctx.probes[0]!
  assert.equal(observed.claims.iss, ctx.identity.issuer)
  assert.equal(observed.claims.aud, ctx.identity.audience)
  assert.equal(observed.claims.clientId, ctx.identity.clientId)
  assert.equal(observed.claims.tenantId, ctx.identity.tenantId)
  assert.equal(observed.claims.ownerNamespace, ctx.identity.ownerNamespace)
  assert.equal(observed.claims.scope, ctx.identity.scope)
  assert.equal(observed.claims.jti, probeBody.probe.jti)
  assert.ok(!probe.text.includes('PRIVATE KEY'))
  assert.ok(!probe.text.includes(observed.token))
  assert.ok(!ctx.output().includes(ctx.privatePem.split('\n')[1] ?? 'PRIVATE-KEY-SENTINEL'))
  const admin = await flowAdminRequest(ctx, endpoint + '?ownerNamespace=wrong&actorId=wrong')
  assert.equal(admin.status, 200)
  assert.equal(ctx.probes.length, 2)
  const signed = ctx.probes[1]!
  assert.equal(signed.claims.ownerNamespace, ctx.identity.ownerNamespace)
  const profile = await flowAdminRequest(ctx, '/v1/workbench')
  assert.equal(profile.status, 200)
  assert.equal(typeof signed.claims.actorId, 'string')
  assert.equal(signed.claims.actorId, (profile.body as { user: { id: string } }).user.id)
  assert.notEqual(signed.claims.jti, observed.claims.jti)
  assert.ok(!admin.text.includes(signed.token))
  assert.equal((admin.body as typeof probeBody).probe.service, 'platform-api')
}
