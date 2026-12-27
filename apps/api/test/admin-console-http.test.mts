import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startCanvasApiHarness, type CanvasApiHarness } from './support/canvas-http-setup.mts'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  invalidInputBody,
  inviteMember,
  roleForbiddenBody,
  type ActiveAccount,
} from './support/permissions-http-flow.mts'
import { createCategory, createPrompt, listResultOf } from './support/prompt-http-client.mts'

const FORBIDDEN_TEXT = [
  'ownerNamespace',
  'passwordHash',
  'password',
  'session_token',
  'sessionSecret',
  'secret',
  'token',
]

type AdminUserRow = {
  userId: string
  name: string
  email: string
  role: string
  mustChangePassword: boolean
}

type AdminUsersBody = {
  status: string
  workspace: { id: string; name: string }
  role: string
  users: AdminUserRow[]
}

type AdminSettingsBody = {
  status: string
  workspace: { id: string; name: string }
  role: string
  workbenches: { workbench: string; label: string }[]
}

type AuditRecord = {
  action: string
  outcome: string
  actorId: string | null
  resourceType: string | null
  resourceId: string | null
  requestDigest: string | null
  resultSummary: Record<string, unknown> | null
}

let harness: CanvasApiHarness | undefined
let ctx: FlowContext
let workspaceId: string
let secondWorkspaceId: string
let owner: ActiveAccount
let admin: ActiveAccount
let member: ActiveAccount
let viewer: ActiveAccount
let outsider: ActiveAccount

function adminPath(workspaceIdValue: string, suffix: string): string {
  return `/v1/workbench/workspaces/${workspaceIdValue}/admin/${suffix}`
}

function assertNoSensitiveText(text: string, forbidden: readonly string[] = FORBIDDEN_TEXT): void {
  for (const value of forbidden) {
    assert.ok(!text.includes(value), `响应不得包含敏感字段 ${value}`)
  }
}

async function putSettings(actor: ActiveAccount, name: string) {
  return ctx.client.request(adminPath(workspaceId, 'settings'), {
    method: 'PUT',
    cookie: actor.cookie,
    body: { name },
  })
}

async function assertInvalidSettingsBodies(): Promise<void> {
  const invalidBodies: unknown[] = [
    {},
    { name: '' },
    { name: '   ' },
    { name: 'x'.repeat(201) },
    { name: '合法名称', ownerNamespace: 'ns_should_not_pass' },
    { name: '合法名称', role: 'owner' },
  ]
  for (const body of invalidBodies) {
    const response = await ctx.client.request(adminPath(workspaceId, 'settings'), {
      method: 'PUT',
      cookie: owner.cookie,
      body,
    })
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
  }
}

async function assertSettingsAudit(updatedName: string, secondName: string): Promise<void> {
  const audit = await ctx.client.request(
    `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/observability/audit?action=admin.settings.update`,
    { cookie: admin.cookie },
  )
  assert.equal(audit.status, 200, audit.text)
  assertNoSensitiveText(audit.text, ['ownerNamespace', 'password', 'sessionSecret', 'secret'])
  const records = (audit.body as { records: AuditRecord[] }).records
  const ownerRecord = records.find((record) => record.actorId === owner.userId)
  const adminRecord = records.find((record) => record.actorId === admin.userId)
  assert.ok(ownerRecord, '缺少所有者设置更新审计')
  assert.ok(adminRecord, '缺少管理员设置更新审计')
  assert.equal(ownerRecord.resourceType, 'workspace')
  assert.equal(ownerRecord.resourceId, workspaceId)
  assert.deepEqual(ownerRecord.resultSummary, { name: updatedName })
  assert.match(ownerRecord.requestDigest ?? '', /^[a-f0-9]{64}$/u)
  assert.deepEqual(adminRecord.resultSummary, { name: secondName })

  const cyAudit = await ctx.client.request(
    `/v1/workbench/workspaces/${workspaceId}/workbenches/cy/observability/audit?action=admin.settings.update`,
    { cookie: owner.cookie },
  )
  assert.equal(cyAudit.status, 200)
  assert.equal((cyAudit.body as { records: AuditRecord[] }).records.length >= 2, true)

  const logs = await ctx.client.request(
    `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/observability/records?action=admin.settings.update&limit=20`,
    { cookie: admin.cookie },
  )
  assert.equal(logs.status, 200, logs.text)
  assert.ok((logs.body as { records: AuditRecord[] }).records.length >= 2)
}

async function setupAccounts(): Promise<void> {
  owner = await createActiveAccount(ctx, 'ic012-owner@example.test', 'IC012 所有者')
  admin = await createActiveAccount(ctx, 'ic012-admin@example.test', 'IC012 管理员')
  member = await createActiveAccount(ctx, 'ic012-member@example.test', 'IC012 成员')
  viewer = await createActiveAccount(ctx, 'ic012-viewer@example.test', 'IC012 只读')
  outsider = await createActiveAccount(ctx, 'ic012-outsider@example.test', 'IC012 外部账号')
  workspaceId = await createWorkspace(ctx, 'IC-012 管理空间', owner.email)
  await grantEntitlement(ctx, owner.cookie, workspaceId, 'ic')
  await grantEntitlement(ctx, owner.cookie, workspaceId, 'cy')
  const invitations = [
    await inviteMember(ctx, owner.cookie, workspaceId, admin.email, 'admin'),
    await inviteMember(ctx, owner.cookie, workspaceId, member.email, 'member'),
    await inviteMember(ctx, owner.cookie, workspaceId, viewer.email, 'viewer'),
  ]
  await acceptInvitation(ctx, admin.cookie, invitations[0]!)
  await acceptInvitation(ctx, member.cookie, invitations[1]!)
  await acceptInvitation(ctx, viewer.cookie, invitations[2]!)
  secondWorkspaceId = await createWorkspace(ctx, 'IC-012 隔离空间', outsider.email)
  await grantEntitlement(ctx, outsider.cookie, secondWorkspaceId, 'ic')
}

before(async () => {
  harness = await startCanvasApiHarness()
  ctx = harness.ctx
  await setupAccounts()
})

after(async () => {
  await harness?.stop()
})

test('所有者与管理员可读取用户和设置且敏感字段不下发', async () => {
  for (const actor of [owner, admin]) {
    const users = await ctx.client.request(adminPath(workspaceId, 'users'), { cookie: actor.cookie })
    assert.equal(users.status, 200, users.text)
    assertNoSensitiveText(users.text)
    const body = users.body as AdminUsersBody
    assert.equal(body.status, 'ok')
    assert.deepEqual(body.workspace, { id: workspaceId, name: 'IC-012 管理空间' })
    assert.equal(body.role, actor === owner ? 'owner' : 'admin')
    assert.equal(body.users.length, 4)
    const emails = body.users.map((row) => row.email).sort()
    assert.deepEqual(emails, [admin.email, member.email, owner.email, viewer.email].sort())
    for (const row of body.users) {
      assert.deepEqual(Object.keys(row).sort(), ['email', 'mustChangePassword', 'name', 'role', 'userId'])
      assert.equal(typeof row.mustChangePassword, 'boolean')
    }
    const settings = await ctx.client.request(adminPath(workspaceId, 'settings'), {
      cookie: actor.cookie,
    })
    assert.equal(settings.status, 200, settings.text)
    assertNoSensitiveText(settings.text)
    const settingsBody = settings.body as AdminSettingsBody
    assert.equal(settingsBody.status, 'ok')
    assert.deepEqual(settingsBody.workspace, { id: workspaceId, name: 'IC-012 管理空间' })
    assert.deepEqual(settingsBody.workbenches.map((entry) => entry.workbench).sort(), ['cy', 'ic'])
    assert.ok(settingsBody.workbenches.every((entry) => entry.label.length > 0))
  }
})

test('普通成员、只读、外部账号与匿名不可直调管理接口', async () => {
  for (const actor of [member, viewer]) {
    for (const suffix of ['users', 'settings']) {
      const response = await ctx.client.request(adminPath(workspaceId, suffix), {
        cookie: actor.cookie,
      })
      assert.equal(response.status, 403, response.text)
      assert.deepEqual(response.body, roleForbiddenBody)
    }
    const update = await ctx.client.request(adminPath(workspaceId, 'settings'), {
      method: 'PUT',
      cookie: actor.cookie,
      body: { name: '越权改名' },
    })
    assert.equal(update.status, 403, update.text)
    assert.deepEqual(update.body, roleForbiddenBody)
  }
  for (const suffix of ['users', 'settings']) {
    const outsiderResponse = await ctx.client.request(adminPath(workspaceId, suffix), {
      cookie: outsider.cookie,
    })
    assert.equal(outsiderResponse.status, 403, outsiderResponse.text)
    assert.deepEqual(outsiderResponse.body, {
      code: 'WORKSPACE_FORBIDDEN',
      message: '无权访问该工作空间',
    })
  }
  const ownerOfOther = await ctx.client.request(adminPath(secondWorkspaceId, 'users'), {
    cookie: owner.cookie,
  })
  assert.equal(ownerOfOther.status, 403)
  assert.deepEqual(ownerOfOther.body, {
    code: 'WORKSPACE_FORBIDDEN',
    message: '无权访问该工作空间',
  })
  for (const suffix of ['users', 'settings']) {
    const anonymous = await ctx.client.request(adminPath(workspaceId, suffix))
    assert.equal(anonymous.status, 401, anonymous.text)
    assert.deepEqual(anonymous.body, { code: 'SESSION_REQUIRED', message: '需要登录' })
  }
  const anonymousUpdate = await ctx.client.request(adminPath(workspaceId, 'settings'), {
    method: 'PUT',
    body: { name: '匿名改名' },
  })
  assert.equal(anonymousUpdate.status, 401)
  const missing = await ctx.client.request(adminPath('ws_missing', 'users'), {
    cookie: owner.cookie,
  })
  assert.equal(missing.status, 403)
})

test('设置更新校验、持久化与审计记录可查', async () => {
  await assertInvalidSettingsBodies()
  const updatedName = 'IC-012 管理空间·已更新'
  const updated = await putSettings(owner, updatedName)
  assert.equal(updated.status, 200, updated.text)
  assertNoSensitiveText(updated.text)
  const updatedBody = updated.body as AdminSettingsBody
  assert.equal(updatedBody.status, 'ok')
  assert.deepEqual(updatedBody.workspace, { id: workspaceId, name: updatedName })
  assert.equal(updatedBody.role, 'owner')
  const workspace = await ctx.client.request(`/v1/workspaces/${workspaceId}`, {
    cookie: admin.cookie,
  })
  assert.equal(workspace.status, 200)
  assert.equal((workspace.body as { workspace: { name: string } }).workspace.name, updatedName)

  const secondName = 'IC-012 管理空间·管理员更新'
  const adminUpdate = await putSettings(admin, secondName)
  assert.equal(adminUpdate.status, 200, adminUpdate.text)
  assert.equal((adminUpdate.body as AdminSettingsBody).workspace.name, secondName)
  await assertSettingsAudit(updatedName, secondName)
})

test('管理员可复用提示词、扩展、用量与日志读取能力', async () => {
  const group = { workspaceId, workbench: 'ic' as const, account: owner }
  await createCategory(ctx, group, { code: 'admin-skill', name: '管理技能分类' })
  const prompt = await createPrompt(ctx, group, {
    categoryCode: 'admin-skill',
    title: '管理技能条目',
    promptText: '合成技能正文',
    tags: ['管理'],
  })
  assert.ok(prompt.id.startsWith('prm_'))
  const prompts = await ctx.client.request(
    `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/prompts?pageSize=20`,
    { cookie: admin.cookie },
  )
  assert.equal(prompts.status, 200, prompts.text)
  const listed = listResultOf(prompts)
  assert.ok(listed.items.some((item) => item.title === '管理技能条目'))

  const extensions = await ctx.client.request(
    `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/extensions`,
    { cookie: admin.cookie },
  )
  assert.equal(extensions.status, 200, extensions.text)
  const extensionBody = extensions.body as {
    status: string
    extensions: { kind: string; name: string; version: string }[]
  }
  assert.equal(extensionBody.status, 'ok')
  assert.equal(extensionBody.extensions.length, 4)

  const usage = await ctx.client.request(
    `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/usage/summary`,
    { cookie: admin.cookie },
  )
  assert.equal(usage.status, 200, usage.text)
  assert.equal((usage.body as { status: string }).status, 'ok')

  const logs = await ctx.client.request(
    `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/observability/records?limit=50`,
    { cookie: admin.cookie },
  )
  assert.equal(logs.status, 200, logs.text)
  const logBody = logs.body as { status: string; records: AuditRecord[] }
  assert.equal(logBody.status, 'ok')
  assert.ok(logBody.records.some((record) => record.action === 'admin.settings.update'))
})

test('撤权后管理接口立即拒绝', async () => {
  const demoted = await ctx.client.request(`/v1/workspaces/${workspaceId}/members/${admin.userId}`, {
    method: 'PATCH',
    cookie: owner.cookie,
    body: { role: 'member' },
  })
  assert.equal(demoted.status, 200, demoted.text)
  const users = await ctx.client.request(adminPath(workspaceId, 'users'), { cookie: admin.cookie })
  assert.equal(users.status, 403, users.text)
  assert.deepEqual(users.body, roleForbiddenBody)
  const update = await ctx.client.request(adminPath(workspaceId, 'settings'), {
    method: 'PUT',
    cookie: admin.cookie,
    body: { name: '撤权后改名' },
  })
  assert.equal(update.status, 403, update.text)
  assert.deepEqual(update.body, roleForbiddenBody)
  const ownerCheck = await ctx.client.request(adminPath(workspaceId, 'settings'), {
    cookie: owner.cookie,
  })
  assert.equal(ownerCheck.status, 200)
  assert.equal((ownerCheck.body as AdminSettingsBody).workspace.name, 'IC-012 管理空间·管理员更新')
})
