import { flowAdminRequest } from './support/platform-admin-http.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import {
  acceptInvitation,
  assertRoleForbidden,
  createActiveAccount,
  inviteMember,
  roleForbiddenBody,
  type PermissionContext,
} from './support/permissions-http-flow.mts'
import {
  jpegBody,
  startTaskHarness,
  taskOf,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import {
  bodyOf,
  reservationOf,
  usageClient,
  type LedgerView,
  type ReservationView,
  type SummaryView,
} from './support/usage-http-harness.mts'

const FEE = 'provider_fee_micros'
const DURATION = 'compute_ms'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

type LogEntry = Record<string, unknown> & { event?: string; action?: string; outcome?: string }

function logEntries(text: string): LogEntry[] {
  const entries: LogEntry[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) continue
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (typeof parsed === 'object' && parsed !== null) entries.push(parsed as LogEntry)
    } catch {
      // 非结构化日志行忽略
    }
  }
  return entries
}

function permissionContext(): PermissionContext {
  return {
    client: createApiClient(h.base),
    authUrl: h.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: h.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => h.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

function usagePath(sc: TaskScenario, suffix = ''): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/usage${suffix}`
}

function usageAs(
  cookie: string,
  sc: TaskScenario,
  method: 'GET' | 'PUT' | 'POST',
  suffix: string,
  body?: unknown,
) {
  return createApiClient(h.base).request(usagePath(sc, suffix), {
    method,
    cookie,
    ...(body === undefined ? {} : { body }),
  })
}

async function addMember(
  sc: TaskScenario,
  label: string,
  role: 'member' | 'viewer',
): Promise<{ userId: string; cookie: string }> {
  const ctx = permissionContext()
  const account = await createActiveAccount(ctx, `base-007-${label}@example.test`, label)
  const invitationId = await inviteMember(
    ctx,
    sc.group.account.cookie,
    sc.group.workspaceId,
    account.email,
    role,
  )
  await acceptInvitation(ctx, account.cookie, invitationId)
  return { userId: account.userId, cookie: account.cookie }
}

async function settledScenario(
  sc: TaskScenario,
  model: string,
): Promise<{ taskId: string; fee: ReservationView }> {
  const u = usageClient(h)
  await u.configure(sc, {
    model,
    taskKind: 'reversal_frame',
    limits: { fee: 5000, duration: 5000 },
    terms: { feeEstimate: 300, durationEstimate: 1000, durationNumerator: 3, durationDenominator: 2 },
  })
  const created = taskOf(
    await h.createTask(sc, jpegBody('base-007-settled', { taskKind: 'reversal_frame' })),
    201,
  )
  const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  h.simulator.setUsageTotals(accepted.executionId!, [
    { unit: FEE, measured: 500, estimated: null, unknownCount: 0 },
    { unit: DURATION, measured: 801, estimated: null, unknownCount: 0 },
  ])
  h.simulator.complete(accepted.executionId!)
  assert.equal(taskOf(await h.postAction(sc, created.id, 'reconcile'), 200).status, 'succeeded')
  const summary = await u.summary(sc, `?taskId=${created.id}`)
  return { taskId: created.id, fee: reservationOf(summary, FEE) }
}

function snapshot(view: SummaryView) {
  return {
    accounts: view.accounts,
    reservations: view.reservations,
    ledgerEntries: view.ledgerEntries,
  }
}

async function assertRoleDeniedWrites(
  sc: TaskScenario,
  model: string,
  setup: { taskId: string; fee: ReservationView },
  members: readonly { userId: string; cookie: string; label: 'member' | 'viewer' }[],
) {
  const body = (userId: string) => ({ userId, model, unit: FEE, limitAmount: 9999 })
  for (const member of members) {
    assertRoleForbidden(await usageAs(member.cookie, sc, 'PUT', '/budgets', body(member.userId)))
    assertRoleForbidden(
      await usageAs(member.cookie, sc, 'POST', '/pricing-rules', {
        taskKind: 'forbidden_rule',
        model,
        terms: [{ unit: FEE, estimateAmount: 999, multiplierNumerator: 1, multiplierDenominator: 1 }],
      }),
    )
    assertRoleForbidden(
      await usageAs(member.cookie, sc, 'POST', '/reversals', {
        reservationId: setup.fee.id,
        amount: 100,
        reason: `forbidden_${member.label}`,
        idempotencyKey: `base007-${member.label}-rev`,
      }),
    )
  }
}

function assertDeniedAudit(text: string, members: readonly { userId: string; label: 'member' | 'viewer' }[]) {
  const deniedLogs = logEntries(text).filter(
    (entry) => entry.event === 'access.decision' && entry.outcome === 'denied',
  )
  for (const [action, member] of [
    ['update_usage_budget', members[0]!],
    ['create_pricing_rule', members[0]!],
    ['reverse_usage_reservation', members[0]!],
    ['update_usage_budget', members[1]!],
    ['create_pricing_rule', members[1]!],
    ['reverse_usage_reservation', members[1]!],
  ] as const) {
    assert.ok(
      deniedLogs.some(
        (entry) =>
          entry.action === action &&
          entry.userId === member.userId &&
          entry.reason === 'role_forbidden' &&
          entry.code === 'ROLE_FORBIDDEN',
      ),
      `缺少拒绝审计 ${action}/${member.userId}`,
    )
  }
}

async function assertOwnerWrites(
  sc: TaskScenario,
  model: string,
  setup: { taskId: string; fee: ReservationView },
  member: { userId: string; label: 'member' | 'viewer' },
) {
  const u = usageClient(h)
  const body = { userId: member.userId, model, unit: FEE, limitAmount: 9999 }
  const ownerBudget = bodyOf(await h.usage(sc, 'PUT', '/budgets', body), 200)
  assert.equal((ownerBudget.account as { userId: string }).userId, member.userId)
  bodyOf(
    await h.usage(sc, 'POST', '/pricing-rules', {
      taskKind: 'audited_rule',
      model,
      terms: [{ unit: FEE, estimateAmount: 123, multiplierNumerator: 1, multiplierDenominator: 1 }],
    }),
    201,
  )
  const reversed = bodyOf(
    await h.usage(sc, 'POST', '/reversals', {
      reservationId: setup.fee.id,
      amount: 200,
      reason: 'owner_adjustment',
      idempotencyKey: 'base007-owner-rev',
    }),
    200,
  )
  assert.equal((reversed.entry as LedgerView).kind, 'reversal')
  const reversedReservation = reversed.reservation as ReservationView
  assert.deepEqual(
    canvasAudit(h.output(), sc.group.account.userId, member.userId, reversedReservation.userId),
    {
      budget: true,
      rule: true,
      reversal: true,
    },
  )
  const afterOwner = await u.summary(sc)
  assert.equal(afterOwner.ledgerEntries.filter((item) => item.kind === 'reversal').length, 1)
  assert.equal(reservationOf(afterOwner, FEE).reversedAmount, 200)
  assert.equal(afterOwner.accounts.find((item) => item.userId === member.userId)?.limitAmount, 9999)
  assert.ok(
    logEntries(h.output()).every(
      (entry) =>
        !(entry.event === 'access.audit' && entry.outcome === 'ok' && entry.userId === member.userId),
    ),
    '成员不应产生成功预算写审计',
  )
}

test('BASE-007 预算管理写接口仅 owner/admin 可用，审计真实操作者与目标用户且拒绝不改账本', async () => {
  const sc = await h.scenario('jm')
  const model = 'frame-model-base007'
  const setup = await settledScenario(sc, model)
  const member = { ...(await addMember(sc, 'member', 'member')), label: 'member' as const }
  const viewer = { ...(await addMember(sc, 'viewer', 'viewer')), label: 'viewer' as const }
  const beforeLedger = snapshot(await usageClient(h).summary(sc, `?taskId=${setup.taskId}`))

  await assertRoleDeniedWrites(sc, model, setup, [member, viewer])
  const memberRead = await usageAs(member.cookie, sc, 'GET', `/summary?taskId=${setup.taskId}`)
  assert.equal(memberRead.status, 200, memberRead.text)
  const memberView = bodyOf(memberRead, 200) as unknown as SummaryView
  assert.deepEqual(memberView.reservations, beforeLedger.reservations)
  assert.deepEqual(memberView.ledgerEntries, beforeLedger.ledgerEntries)
  assert.deepEqual(memberView.accounts, [])
  const viewerRead = usageAs(viewer.cookie, sc, 'GET', `/summary?taskId=${setup.taskId}`)
  assert.equal((await viewerRead).status, 200)
  const afterDenied = await usageClient(h).summary(sc, `?taskId=${setup.taskId}`)
  assert.deepEqual(snapshot(afterDenied), beforeLedger)

  assertDeniedAudit(h.output(), [member, viewer])
  await assertOwnerWrites(sc, model, setup, member)
})

function canvasAudit(text: string, ownerId: string, targetUserId: string, reversalTargetId: string) {
  const audits = logEntries(text).filter(
    (entry) => entry.event === 'access.audit' && entry.outcome === 'ok' && entry.userId === ownerId,
  )
  const budget = audits.find(
    (entry) =>
      entry.action === 'update_usage_budget' &&
      entry.actorUserId === ownerId &&
      entry.targetUserId === targetUserId,
  )
  const rule = audits.find(
    (entry) =>
      entry.action === 'create_pricing_rule' && entry.actorUserId === ownerId && entry.targetUserId === null,
  )
  const reversal = audits.find(
    (entry) =>
      entry.action === 'reverse_usage_reservation' &&
      entry.actorUserId === ownerId &&
      entry.targetUserId === reversalTargetId,
  )
  return { budget: budget !== undefined, rule: rule !== undefined, reversal: reversal !== undefined }
}

test('BASE-007 成员不能通过伪造身份跨工作区写入预算或冲正', async () => {
  const sc = await h.scenario('cy')
  const model = 'frame-model-base007-cross'
  const setup = await settledScenario(sc, model)
  const otherWorkspace = await h.scenario('jm')
  const outsider = await addMember(otherWorkspace, 'outsider', 'member')
  const u = usageClient(h)
  const before = snapshot(await u.summary(sc, `?taskId=${setup.taskId}`))
  const response = await usageAs(outsider.cookie, sc, 'PUT', '/budgets', {
    userId: outsider.userId,
    model,
    unit: FEE,
    limitAmount: 1000,
  })
  assert.equal(response.status, 403)
  assert.ok(
    (response.body as { code?: string }).code === 'WORKBENCH_FORBIDDEN' ||
      (response.body as { code?: string }).code === 'ROLE_FORBIDDEN' ||
      JSON.stringify(response.body) === JSON.stringify(roleForbiddenBody),
    `跨工作区响应异常: ${response.text}`,
  )
  const crossReversal = await usageAs(outsider.cookie, sc, 'POST', '/reversals', {
    reservationId: setup.fee.id,
    amount: 50,
    reason: 'cross_workspace',
    idempotencyKey: 'base007-cross-rev',
  })
  assert.equal(crossReversal.status, 403)
  assert.deepEqual(snapshot(await u.summary(sc, `?taskId=${setup.taskId}`)), before)
})

test('BASE-007 非管理成员只能汇总本人用量，保留同工作台按任务核账', async () => {
  const sc = await h.scenario('ic')
  const setup = await settledScenario(sc, 'summary-owner-model')
  const u = usageClient(h)
  const before = snapshot(await u.summary(sc))
  assert.ok(before.accounts.length > 0 && before.ledgerEntries.length > 0)
  const taskPath = '/summary?taskId=' + setup.taskId
  const task = snapshot(await u.summary(sc, '?taskId=' + setup.taskId))
  for (const role of ['member', 'viewer'] as const) {
    const identity = await addMember(sc, 'summary-' + role, role)
    const query = (suffix: string) => usageAs(identity.cookie, sc, 'GET', suffix)
    const other = 'userId=' + sc.group.account.userId
    assertRoleForbidden(await query('/summary?' + other))
    assertRoleForbidden(await query(taskPath + '&' + other))
    const shared = bodyOf(await query(taskPath), 200) as unknown as SummaryView
    assert.deepEqual(shared.reservations, task.reservations)
    assert.deepEqual(shared.ledgerEntries, task.ledgerEntries)
    assert.deepEqual(shared.accounts, [])
    for (const filter of [
      '',
      '?userId=' + identity.userId,
      '?model=summary-owner-model',
      '?unit=' + FEE,
      '?projectId=' + sc.project.id,
    ]) {
      const mine = bodyOf(await query('/summary' + filter), 200) as unknown as SummaryView
      assert.deepEqual(snapshot(mine), { accounts: [], reservations: [], ledgerEntries: [] })
    }
    const configured = await usageAs(sc.group.account.cookie, sc, 'PUT', '/budgets', {
      userId: identity.userId,
      model: 'summary-member-model',
      unit: FEE,
      limitAmount: 500,
    })
    assert.equal(configured.status, 200)
    const own = bodyOf(await query('/summary'), 200) as unknown as SummaryView
    assert.deepEqual(
      own.accounts.map((item) => item.userId),
      [identity.userId],
    )
    assert.deepEqual(snapshot(await u.summary(sc, '?userId=' + identity.userId)), snapshot(own))
  }
  assert.deepEqual(snapshot(await u.summary(sc, '?userId=' + sc.group.account.userId)), before)
})

test('QA-SHARED 四角色开户及调额只允许本次开通的可写成员，撤权保留旧账', async () => {
  const sc = await h.scenario('ic')
  const { userId } = await addMember(sc, 'budget-target', 'member')
  const roles = '/v1/workspaces/' + sc.group.workspaceId + '/roles/'
  const admin = (path: string, body?: unknown) =>
    flowAdminRequest(permissionContext(), roles + path, body ? { method: 'POST', body } : {})
  const plan = bodyOf(await admin('preview'), 200) as { revision: string; openings: { id: string }[] }
  bodyOf(await admin('activate', { revision: plan.revision }), 200)
  const write = (target: string, createOnly = false) =>
    h.usage(sc, 'PUT', '/budgets', {
      userId: target,
      model: 'frame-model-v1',
      unit: FEE,
      limitAmount: createOnly ? 500 : 800,
      ...(createOnly && { createOnly }),
    })
  bodyOf(await write(userId, true), 200)
  bodyOf(await write(sc.group.account.userId, true), 200)
  bodyOf(await write(userId), 200)
  const summary = () => usageClient(h).summary(sc)
  const before = await summary()
  const foreign = (await h.scenario('cy')).group.account.userId
  const denied = bodyOf(await write(foreign, true), 403)
  assert.ok(!JSON.stringify(denied).includes(foreign))
  for (const role of ['viewer', null]) {
    const entitlementId = plan.openings[0]!.id
    bodyOf(await admin('assign', { userId, workbench: 'ic', entitlementId, role }), 200)
    assert.deepEqual(bodyOf(await write(userId, true), 403), denied)
    assert.deepEqual(bodyOf(await write(userId), 403), denied)
    assert.deepEqual(await summary(), before)
  }
})
