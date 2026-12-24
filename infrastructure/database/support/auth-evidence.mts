import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { connectGeneratedClient, type ConnectedAuthClient } from '@optisensus/database'

const BETTER_AUTH_HASH = /^[0-9a-f]{32}:[0-9a-f]{128}$/u
const SHA256_HEX = /^[0-9a-f]{64}$/u

async function withAuthDb<T>(authUrl: string, fn: (client: ConnectedAuthClient) => Promise<T>): Promise<T> {
  const client = await connectGeneratedClient('auth', authUrl)
  try {
    return await fn(client)
  } finally {
    await client.$disconnect()
  }
}

export type StoredCredential = {
  userId: string
  passwordHash: string
  sessionTokens: string[]
  sessionRows: Record<string, unknown>[]
}

export async function readStoredCredential(
  authUrl: string,
  email: string,
  expectedMustChangePassword: boolean,
): Promise<StoredCredential> {
  return withAuthDb(authUrl, async (client) => {
    const user = await client.user.findUnique({ where: { email } })
    assert.ok(user, `Better Auth auth.user 中应存在 ${email}`)
    assert.equal(user.role, 'user', 'admin 插件应为新用户写入默认角色')
    assert.equal(user.banned, false)
    assert.equal(user.banReason, null)
    assert.equal(user.banExpires, null)
    assert.equal(user.mustChangePassword, expectedMustChangePassword)
    const userId = String(user.id)
    const accounts = await client.account.findMany({ where: { userId, providerId: 'credential' } })
    assert.equal(accounts.length, 1, 'Better Auth auth.account 应保存唯一凭据账号')
    const account = accounts[0]!
    assert.equal(account.accountId, userId)
    const passwordHash = String(account.password)
    assert.match(passwordHash, BETTER_AUTH_HASH, '密码哈希应为 Better Auth 原生格式')
    const sessionRows = await client.session.findMany({ where: { userId } })
    return {
      userId,
      passwordHash,
      sessionRows,
      sessionTokens: sessionRows.map((row) => String(row.token)),
    }
  })
}

export async function assertStoredAccountAbsent(authUrl: string, email: string): Promise<void> {
  const user = await withAuthDb(authUrl, (client) => client.user.findUnique({ where: { email } }))
  assert.equal(user, null, `公开注册不得在 auth.user 中创建 ${email}`)
}

export async function assertStoredEmailInUse(authUrl: string, email: string): Promise<void> {
  const users = await withAuthDb(authUrl, (client) => client.user.findMany({ where: { email } }))
  assert.equal(users.length, 1, '重复创建不得写入第二个用户')
}

export async function assertStoredCredentialHash(
  authUrl: string,
  email: string,
  previousHash: string,
): Promise<string> {
  const state = await readStoredCredential(authUrl, email, false)
  assert.match(state.passwordHash, BETTER_AUTH_HASH)
  assert.notEqual(state.passwordHash, previousHash, '改密或重置后凭据哈希必须变化')
  return state.passwordHash
}

export type StoredResetRequest = {
  status: string
  tokenHash: string | null
  consumedAt: unknown
  expiresAt: unknown
}

export async function readStoredResetRequest(
  authUrl: string,
  requestId: string,
): Promise<StoredResetRequest> {
  const row = await withAuthDb(authUrl, (client) =>
    client.passwordResetRequest.findUnique({ where: { id: requestId } }),
  )
  assert.ok(row, '审批层应保存重置请求')
  return {
    status: String(row.status),
    tokenHash: typeof row.tokenHash === 'string' ? row.tokenHash : null,
    consumedAt: row.consumedAt,
    expiresAt: row.expiresAt,
  }
}

export function assertResetTokenStoredHashed(tokenHash: string | null, resetToken: string): void {
  assert.ok(tokenHash, '审核通过后应保存令牌摘要')
  assert.match(tokenHash, SHA256_HEX)
  assert.equal(tokenHash, createHash('sha256').update(resetToken, 'utf8').digest('hex'))
  assert.notEqual(tokenHash, resetToken, '审批表不得保存明文重置令牌')
}

export async function assertStoredSessions(
  authUrl: string,
  email: string,
  expectedMustChangePassword: boolean,
  expectedCount: number,
): Promise<StoredCredential> {
  const state = await readStoredCredential(authUrl, email, expectedMustChangePassword)
  assert.equal(state.sessionTokens.length, expectedCount, 'Better Auth auth.session 行数应匹配当前活跃会话')
  for (const row of state.sessionRows) {
    assert.equal(row.impersonatedBy, null)
    assert.ok(row.expiresAt instanceof Date)
  }
  return state
}
