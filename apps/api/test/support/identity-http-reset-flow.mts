import assert from 'node:assert/strict'
import { signedSessionParts, type Session } from './identity-http-client.mts'
import {
  assertResetTokenStoredHashed,
  assertStoredCredentialHash,
  assertStoredSessions,
  readStoredCredential,
  readStoredResetRequest,
} from '../../../../infrastructure/database/support/auth-evidence.mts'
import {
  initialPassword,
  nextPassword,
  resetEmail,
  resetInitial,
  resetNext,
  type FlowContext,
} from './identity-http-fixtures.mts'
import {
  flowAdminRequest,
  PLATFORM_ADMIN_INITIAL_PASSWORD,
  PLATFORM_ADMIN_PASSWORD,
} from './platform-admin-http.mts'

const ownerEmail = 'test-ic-owner@example.test'

export type LogSecretSessions = {
  firstSession: Session
  secondSession: Session
  resetToken: string
  resetLink: string
}

export async function createResetAccount(ctx: FlowContext): Promise<Session> {
  const resetUser = await flowAdminRequest(ctx, '/v1/admin/users', {
    method: 'POST',
    body: { email: resetEmail, name: '合成重置账号', password: resetInitial },
  })
  assert.equal(resetUser.status, 201)
  const resetSignIn = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: resetEmail, password: resetInitial },
  })
  assert.equal(resetSignIn.status, 200)
  const resetSession = ctx.client.sessionFrom(resetSignIn)
  const parts = signedSessionParts(resetSession.value)
  const stored = await assertStoredSessions(ctx.authUrl, resetEmail, true, 1)
  assert.equal(stored.sessionTokens[0], parts.token)
  return resetSession
}

export async function requestPendingReset(ctx: FlowContext): Promise<string> {
  const unknownForgot = await ctx.client.request('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'unknown-account@example.test' },
  })
  assert.equal(unknownForgot.status, 202)
  assert.deepEqual(unknownForgot.body, { status: 'accepted' })
  const forgot = await ctx.client.request('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: resetEmail },
  })
  assert.equal(forgot.status, 202)
  assert.deepEqual(forgot.body, { status: 'accepted' })
  assert.ok(!forgot.text.includes('token'))
  assert.ok(!forgot.text.includes('reset-password'))

  const pendingList = await flowAdminRequest(ctx, '/v1/admin/password-reset-requests')
  assert.equal(pendingList.status, 200)
  const pendingRequests = (pendingList.body as { requests: { id: string; email: string; status: string }[] })
    .requests
  const pending = pendingRequests.find((item) => item.email === resetEmail && item.status === 'pending')
  assert.ok(pending, '管理员应看到待审核的重置请求')
  const stored = await readStoredResetRequest(ctx.authUrl, pending.id)
  assert.equal(stored.status, 'pending')
  assert.equal(stored.tokenHash, null, '未审核请求不得产生可用重置令牌')
  assert.equal(stored.expiresAt, null)
  return pending.id
}

export async function verifyResetBlockedBeforeApproval(ctx: FlowContext, pendingId: string): Promise<void> {
  const cannotResetBeforeApproval = await ctx.client.request('/api/auth/reset-password', {
    method: 'POST',
    body: { token: pendingId, newPassword: resetNext },
  })
  assert.equal(cannotResetBeforeApproval.status, 400)
  assert.equal((cannotResetBeforeApproval.body as { code?: string }).code, 'INVALID_RESET_TOKEN')
  const stored = await readStoredResetRequest(ctx.authUrl, pendingId)
  assert.equal(stored.status, 'pending')
  assert.equal(stored.tokenHash, null)
}

export type ApprovedReset = { requestId: string; token: string; link: string }

export async function approvePendingReset(ctx: FlowContext, pendingId: string): Promise<ApprovedReset> {
  const approve = await flowAdminRequest(ctx, `/v1/admin/password-reset-requests/${pendingId}/approve`, {
    method: 'POST',
  })
  assert.equal(approve.status, 200)
  const approveBody = approve.body as {
    request: { status: string; expiresAt: string; tokenHash?: string }
    resetLink: string
  }
  assert.equal(approveBody.request.status, 'approved')
  assert.ok(!('tokenHash' in approveBody.request))
  assert.ok(approveBody.resetLink.startsWith('http://127.0.0.1:3100/reset-password?token='))
  assert.ok(approveBody.request.expiresAt)
  const resetToken = new URL(approveBody.resetLink).searchParams.get('token')
  assert.ok(resetToken)
  const ttlSeconds = (Date.parse(approveBody.request.expiresAt) - Date.now()) / 1000
  assert.ok(ttlSeconds > 0 && ttlSeconds <= 600, `重置链接应为短时: ${ttlSeconds}`)
  const stored = await readStoredResetRequest(ctx.authUrl, pendingId)
  assert.equal(stored.status, 'approved')
  assertResetTokenStoredHashed(stored.tokenHash, resetToken)

  const approveAgain = await flowAdminRequest(ctx, `/v1/admin/password-reset-requests/${pendingId}/approve`, {
    method: 'POST',
  })
  assert.equal(approveAgain.status, 409)
  return { requestId: pendingId, token: resetToken, link: approveBody.resetLink }
}

async function verifyResetConsumedState(
  ctx: FlowContext,
  approved: ApprovedReset,
  previousHash: string,
): Promise<void> {
  const newHash = await assertStoredCredentialHash(ctx.authUrl, resetEmail, previousHash)
  assert.match(newHash, /^[0-9a-f]{32}:[0-9a-f]{128}$/u)
  await assertStoredSessions(ctx.authUrl, resetEmail, false, 0)
  const stored = await readStoredResetRequest(ctx.authUrl, approved.requestId)
  assert.equal(stored.status, 'consumed')
  assert.ok(stored.consumedAt)
  assertResetTokenStoredHashed(stored.tokenHash, approved.token)
}

export async function consumeApprovedReset(
  ctx: FlowContext,
  approved: ApprovedReset,
  resetSession: Session,
): Promise<void> {
  const before = await readStoredCredential(ctx.authUrl, resetEmail, true)
  const reset = await ctx.client.request('/api/auth/reset-password', {
    method: 'POST',
    body: { token: approved.token, newPassword: resetNext },
  })
  assert.equal(reset.status, 200)
  assert.equal((reset.body as { requireSignIn?: boolean }).requireSignIn, true)
  const resetSetCookie = reset.headers.getSetCookie().join('; ')
  assert.ok(!resetSetCookie.includes(approved.token))
  assert.ok(!reset.text.includes(approved.token))
  await verifyResetConsumedState(ctx, approved, before.passwordHash)

  const resetSessionAfter = await ctx.client.request('/v1/workbench', {
    cookie: resetSession.cookie,
  })
  assert.equal(resetSessionAfter.status, 401)
  const oldResetPassword = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: resetEmail, password: resetInitial },
  })
  assert.equal(oldResetPassword.status, 401)
  const newResetPassword = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: resetEmail, password: resetNext },
  })
  assert.equal(newResetPassword.status, 200)
  const newSession = ctx.client.sessionFrom(newResetPassword)
  const parts = signedSessionParts(newSession.value)
  const stored = await assertStoredSessions(ctx.authUrl, resetEmail, false, 1)
  assert.equal(stored.sessionTokens[0], parts.token)
  const reused = await ctx.client.request('/api/auth/reset-password', {
    method: 'POST',
    body: { token: approved.token, newPassword: 'reuse-Synthetic-2026!' },
  })
  assert.equal(reused.status, 400)
  assert.equal((reused.body as { code?: string }).code, 'INVALID_RESET_TOKEN')
}

export async function verifyResetRejected(ctx: FlowContext): Promise<void> {
  await ctx.client.request('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: resetEmail },
  })
  const rejectList = await flowAdminRequest(ctx, '/v1/admin/password-reset-requests')
  const rejectRequest = (
    rejectList.body as { requests: { id: string; email: string; status: string }[] }
  ).requests.find((item) => item.email === resetEmail && item.status === 'pending')
  assert.ok(rejectRequest)
  const reject = await flowAdminRequest(ctx, `/v1/admin/password-reset-requests/${rejectRequest.id}/reject`, {
    method: 'POST',
  })
  assert.equal(reject.status, 200)
  const rejectBody = reject.body as { request: { status: string }; resetLink?: string }
  assert.equal(rejectBody.request.status, 'rejected')
  assert.equal(rejectBody.resetLink, undefined)
  const stored = await readStoredResetRequest(ctx.authUrl, rejectRequest.id)
  assert.equal(stored.status, 'rejected')
  assert.equal(stored.tokenHash, null)
}

export async function verifySignOutAndLogRedaction(
  ctx: FlowContext,
  sessions: LogSecretSessions,
): Promise<void> {
  const signOut = await ctx.client.request('/api/auth/sign-out', {
    method: 'POST',
    cookie: sessions.secondSession.cookie,
  })
  assert.equal(signOut.status, 200)
  assert.ok(
    signOut.headers
      .getSetCookie()
      .some((value) => value.startsWith('better-auth.session_token=;') && value.includes('Max-Age=0')),
  )
  const signedOutSession = await ctx.client.request('/v1/workbench', {
    cookie: sessions.secondSession.cookie,
  })
  assert.equal(signedOutSession.status, 401)
  await assertStoredSessions(ctx.authUrl, ownerEmail, false, 0)

  const output = ctx.output()
  const secretValues = [
    initialPassword,
    nextPassword,
    resetInitial,
    resetNext,
    sessions.resetToken,
    sessions.resetLink,
    ctx.adminToken,
    PLATFORM_ADMIN_INITIAL_PASSWORD,
    PLATFORM_ADMIN_PASSWORD,
    ctx.sessionSecret,
    ctx.privatePem,
    sessions.firstSession.value,
    sessions.secondSession.value,
  ]
  for (const secretValue of secretValues) {
    assert.ok(!output.includes(secretValue), '日志不得包含口令、会话、链接或密钥')
  }
  assert.ok(!output.includes('PRIVATE KEY'))
}
