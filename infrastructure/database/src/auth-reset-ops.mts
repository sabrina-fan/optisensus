import { hashResetToken, newResetToken } from './auth-reset-token.mts'
import type { AuthDeps } from './auth-deps.mts'
import { fail } from './auth-errors.mts'
import { nullableDateOf, resetRequestView, text, userFromJoin, type Row } from './auth-rows.mts'
import type { PasswordResetRequestView } from './auth-types.mts'
import { assertPassword } from './auth-validation.mts'

const INVALID_RESET_MESSAGE = '重置链接无效或已过期'

async function joinedResetView(deps: AuthDeps, requestId: string): Promise<PasswordResetRequestView> {
  const row = await deps.client.passwordResetRequest.findUnique({
    where: { id: requestId },
    include: { user: true },
  })
  if (!row) fail('RESET_REQUEST_NOT_FOUND', '重置请求不存在')
  return resetRequestView(row, text(userFromJoin(row), 'email'))
}

function normalizeReviewer(reviewer: string): string {
  if (typeof reviewer !== 'string' || reviewer.trim().length === 0) {
    fail('INVALID_INPUT', '审核人不能为空')
  }
  return reviewer.trim()
}

async function rejectReset(
  deps: AuthDeps,
  requestId: string,
  reviewer: string,
  reviewedAt: Date,
): Promise<{ request: PasswordResetRequestView }> {
  const update = await deps.client.passwordResetRequest.updateMany({
    where: { id: requestId, status: 'pending' },
    data: { status: 'rejected', reviewedAt, reviewedBy: reviewer },
  })
  if (update.count !== 1) fail('RESET_REQUEST_NOT_PENDING', '重置请求已审核')
  return { request: await joinedResetView(deps, requestId) }
}

async function approveReset(
  deps: AuthDeps,
  requestId: string,
  reviewer: string,
  reviewedAt: Date,
): Promise<{ request: PasswordResetRequestView; resetToken: string }> {
  const resetToken = newResetToken()
  const expiresAt = new Date(reviewedAt.getTime() + deps.resetTtlSeconds * 1000)
  const update = await deps.client.passwordResetRequest.updateMany({
    where: { id: requestId, status: 'pending' },
    data: {
      status: 'approved',
      tokenHash: hashResetToken(resetToken),
      expiresAt,
      reviewedAt,
      reviewedBy: reviewer,
      consumedAt: null,
    },
  })
  if (update.count !== 1) fail('RESET_REQUEST_NOT_PENDING', '重置请求已审核')
  return { request: await joinedResetView(deps, requestId), resetToken }
}

function isUsableResetRequest(row: Row, nowDate: Date): boolean {
  if (text(row, 'status') !== 'approved') return false
  if (nullableDateOf(row, 'consumedAt') !== null) return false
  const expiresAt = nullableDateOf(row, 'expiresAt')
  return expiresAt !== null && expiresAt.getTime() > nowDate.getTime()
}

function resetTokenHash(token: string): string {
  if (typeof token !== 'string' || token.length === 0) fail('INVALID_RESET_TOKEN', INVALID_RESET_MESSAGE)
  return hashResetToken(token)
}

export async function listPasswordResetRequests(deps: AuthDeps): Promise<PasswordResetRequestView[]> {
  const rows = await deps.client.passwordResetRequest.findMany({
    orderBy: { requestedAt: 'desc' },
    include: { user: true },
  })
  return rows.map((row) => resetRequestView(row, text(userFromJoin(row), 'email')))
}

export async function reviewPasswordReset(
  deps: AuthDeps,
  input: { requestId: string; decision: 'approve' | 'reject'; reviewer: string },
): Promise<{ request: PasswordResetRequestView; resetToken?: string }> {
  if (input.decision !== 'approve' && input.decision !== 'reject') {
    fail('INVALID_INPUT', '审核决定无效')
  }
  const reviewer = normalizeReviewer(input.reviewer)
  const current = await deps.client.passwordResetRequest.findUnique({
    where: { id: input.requestId },
  })
  if (!current) fail('RESET_REQUEST_NOT_FOUND', '重置请求不存在')
  if (text(current, 'status') !== 'pending') {
    fail('RESET_REQUEST_NOT_PENDING', '重置请求已审核')
  }
  const reviewedAt = deps.now()
  if (input.decision === 'reject') {
    return rejectReset(deps, input.requestId, reviewer, reviewedAt)
  }
  return approveReset(deps, input.requestId, reviewer, reviewedAt)
}

export async function resetPassword(
  deps: AuthDeps,
  input: { token: string; newPassword: string },
): Promise<{ userId: string }> {
  const newPassword = assertPassword(input.newPassword, '新密码')
  const tokenHash = resetTokenHash(input.token)
  const request = await deps.client.passwordResetRequest.findUnique({ where: { tokenHash } })
  const nowDate = deps.now()
  if (!request || !isUsableResetRequest(request, nowDate)) {
    fail('INVALID_RESET_TOKEN', INVALID_RESET_MESSAGE)
  }
  const requestId = text(request, 'id')
  const userId = text(request, 'userId')
  const credential = await deps.context.internalAdapter.findCredentialAccount(userId)
  if (!credential) fail('INVALID_RESET_TOKEN', '账号凭据不存在')
  const passwordHash = await deps.context.password.hash(newPassword)
  const consumed = await deps.client.passwordResetRequest.updateMany({
    where: {
      id: requestId,
      status: 'approved',
      tokenHash,
      consumedAt: null,
      expiresAt: { gt: nowDate },
    },
    data: { status: 'consumed', consumedAt: nowDate },
  })
  if (consumed.count !== 1) fail('INVALID_RESET_TOKEN', INVALID_RESET_MESSAGE)
  await deps.context.internalAdapter.updatePassword(userId, passwordHash)
  await deps.context.internalAdapter.deleteUserSessions(userId)
  await deps.context.internalAdapter.updateUser(userId, { mustChangePassword: false })
  return { userId }
}
