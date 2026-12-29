import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  extensionLabel,
  manageableEntries,
  parseAdminExtensionsPayload,
  parseAdminLogsPayload,
  parseAdminSettingsPayload,
  parseAdminUsersPayload,
} from '../lib/admin-console-model.ts'
import {
  adminNavigationHref,
  adminNavigationKey,
  buildAdminShellNavigation,
  buildShellNavigation,
} from '../lib/shell-navigation.ts'
import type { WorkspaceEntry } from '../lib/workbench-model.ts'

import { budgetTotalsByUnit, unitLabel } from '../lib/usage-units.ts'

test('PL-002 用量按单位汇总同类账户，不把微元、毫秒、字符和不同词元相加', () => {
  const row = (unit: string, amount: number) => ({
    unit,
    limitAmount: amount,
    reservedAmount: 2,
    settledAmount: 3,
    reversedAmount: 1,
    availableAmount: amount - 4,
  })
  const fee = row('provider_fee_micros', Number.MAX_SAFE_INTEGER)
  const totals = budgetTotalsByUnit([
    fee,
    row('compute_ms', 1200),
    fee,
    row('input_tokens', 12),
    row('output_tokens', 24),
    row('total_tokens', 36),
    row('audio_ms', 1200),
    row('characters', 180),
  ])
  assert.equal(totals.length, 7)
  assert.equal(new Set(totals.map(({ unit }) => unitLabel(unit))).size, 7)
  assert.deepEqual(
    totals.find((item) => item.unit === fee.unit),
    {
      unit: fee.unit,
      limitAmount: 18014398509481982n,
      reservedAmount: 4n,
      settledAmount: 6n,
      reversedAmount: 2n,
      availableAmount: 18014398509481974n,
    },
  )
  assert.equal(totals.find((item) => item.unit === 'compute_ms')?.limitAmount, 1200n)
  assert.equal(totals.find((item) => item.unit === 'total_tokens')?.limitAmount, 36n)
  assert.deepEqual(budgetTotalsByUnit([]), [])
  assert.equal(budgetTotalsByUnit([row('characters', 1.2)])[0]?.limitAmount, null)
  assert.equal(unitLabel('custom'), 'custom')
})

const SECRET = 'SYNTHETIC-ADMIN-SECRET-MARKER'

function usersPayload(overrides: Record<string, unknown> = {}) {
  return {
    status: 'ok',
    workspace: { id: 'ws_1', name: '空间' },
    role: 'admin',
    users: [
      {
        userId: 'u1',
        name: 'x',
        email: 'a@example.test',
        role: 'member',
        mustChangePassword: false,
      },
    ],
    ...overrides,
  }
}

test('用户响应解析剥离敏感字段并拒绝非法结构', () => {
  const users = parseAdminUsersPayload(
    usersPayload({
      workspace: { id: 'ws_1', name: '空间', ownerNamespace: SECRET },
      users: [
        {
          userId: 'u1',
          name: '张三',
          email: 'a@example.test',
          role: 'member',
          mustChangePassword: false,
          passwordHash: SECRET,
          token: SECRET,
        },
      ],
      password: SECRET,
    }),
  )
  assert.ok(users)
  assert.equal(users.users.length, 1)
  assert.equal(JSON.stringify(users).includes(SECRET), false)
  assert.deepEqual(Object.keys(users.users[0]!).sort(), [
    'email',
    'mustChangePassword',
    'name',
    'role',
    'userId',
  ])
})

test('用户响应解析拒绝非法角色与改密标记', () => {
  assert.equal(
    parseAdminUsersPayload(
      usersPayload({
        users: [
          {
            userId: 'u1',
            name: 'x',
            email: 'a@example.test',
            role: 'superuser',
            mustChangePassword: false,
          },
        ],
      }),
    ),
    undefined,
  )
  assert.equal(
    parseAdminUsersPayload(
      usersPayload({
        users: [
          {
            userId: 'u1',
            name: 'x',
            email: 'a@example.test',
            role: 'member',
            mustChangePassword: 'no',
          },
        ],
      }),
    ),
    undefined,
  )
})

test('设置响应解析剥离敏感字段并拒绝非法工作台', () => {
  const settings = parseAdminSettingsPayload({
    status: 'ok',
    workspace: { id: 'ws_1', name: '空间' },
    role: 'admin',
    workbenches: [{ workbench: 'ic', label: 'IC 工作台', ownerNamespace: SECRET }],
    ownerNamespace: SECRET,
  })
  assert.ok(settings)
  assert.equal(JSON.stringify(settings).includes(SECRET), false)
  assert.equal(
    parseAdminSettingsPayload({
      status: 'ok',
      workspace: { id: 'ws_1', name: '空间' },
      role: 'admin',
      workbenches: [{ workbench: 'ic' }],
    }),
    undefined,
  )
})

test('扩展响应只保留白名单字段', () => {
  const extensions = parseAdminExtensionsPayload({
    status: 'ok',
    extensions: [
      {
        kind: 'media',
        name: 'frame-extract',
        version: '1.0.0',
        featureId: 'PL-004',
        title: '取帧',
        resourceClass: 'media',
        workbenches: ['ic', 'cy'],
        secret: SECRET,
        permissions: [SECRET],
      },
    ],
    secret: SECRET,
  })
  assert.ok(extensions)
  assert.equal(extensions.length, 1)
  assert.equal(extensionLabel(extensions[0]!), 'media:frame-extract@1.0.0')
  assert.equal(JSON.stringify(extensions).includes(SECRET), false)
  assert.equal(parseAdminExtensionsPayload({ status: 'ok', extensions: [{ kind: 'media' }] }), undefined)
})

test('日志响应只保留白名单字段并拒绝非法耗时', () => {
  const logs = parseAdminLogsPayload({
    status: 'ok',
    records: [
      {
        traceId: 't1',
        workspaceId: 'ws_1',
        workbench: 'ic',
        projectId: null,
        category: 'audit',
        action: 'admin.settings.update',
        outcome: 'ok',
        actorId: 'u1',
        resourceType: 'workspace',
        resourceId: 'ws_1',
        resourceVersion: null,
        requestDigest: 'digest',
        resultSummary: { name: 'x' },
        errorCode: null,
        durationMs: 5,
        createdAt: '2026-12-24T00:00:00.000Z',
        ownerNamespace: SECRET,
      },
    ],
  })
  assert.ok(logs)
  assert.equal(logs.length, 1)
  assert.equal(logs[0]!.action, 'admin.settings.update')
  assert.equal(JSON.stringify(logs).includes(SECRET), false)
  assert.equal(parseAdminLogsPayload({ status: 'ok', records: [{ traceId: 't1' }] }), undefined)
  assert.equal(
    parseAdminLogsPayload({
      status: 'ok',
      records: [
        { traceId: 't1', category: 'audit', action: 'a', outcome: 'ok', createdAt: 'x', durationMs: -1 },
      ],
    }),
    undefined,
  )
})

function scopedWorkspace(
  id: string,
  name: string,
  workbench: 'ic' | 'jm',
  label: string,
  role: 'admin' | 'member',
): WorkspaceEntry {
  return {
    id,
    name,
    workbenches: [
      {
        workbench,
        label,
        role,
        entitlementId: 'ent-' + workbench,
        canConfigure: role === 'admin',
        canManageMembers: role === 'admin',
        canWrite: true,
        projects: [],
      },
    ],
  }
}

test('管理后台导航仅对逐台工作台管理员追加入口', () => {
  const workspaces: WorkspaceEntry[] = [
    scopedWorkspace('ws-owner', '管理员空间', 'ic', 'IC', 'admin'),
    scopedWorkspace('ws-member', '成员空间', 'ic', 'IC', 'member'),
    scopedWorkspace('ws-admin', '另外管理员空间', 'jm', 'JM', 'admin'),
  ]
  const base = buildShellNavigation(workspaces)
  const admin = buildAdminShellNavigation(workspaces)
  const baseOwner = base[0]!
  const adminOwner = admin[0]!
  const adminLinks = adminOwner.workbenches
  assert.equal(adminLinks.length, baseOwner.workbenches.length + 1)
  const last = adminLinks.at(-1)!
  assert.equal(last.key, adminNavigationKey('ws-owner'))
  assert.equal(last.label, '管理后台')
  assert.equal(last.href, '/workbench/admin?workspaceId=ws-owner')
  assert.deepEqual(admin[1], base[1])
  assert.equal(admin[2]!.workbenches.length, 2)
  assert.equal(adminNavigationHref('ws space'), '/workbench/admin?workspaceId=ws%20space')
})

test('混合角色只筛出可管理的工作台，不把只读或普通成员台当管理入口', () => {
  const mixed: WorkspaceEntry = {
    id: 'ws-mixed',
    name: '混合角色空间',
    workbenches: [
      {
        workbench: 'ic',
        label: 'IC 工作台',
        role: 'viewer',
        entitlementId: 'ent-ic',
        canConfigure: false,
        canManageMembers: false,
        canWrite: false,
        projects: [],
      },
      {
        workbench: 'cy',
        label: 'CY 工作台',
        role: 'admin',
        entitlementId: 'ent-cy',
        canConfigure: true,
        canManageMembers: true,
        canWrite: true,
        projects: [],
      },
      {
        workbench: 'jm',
        label: 'JM 工作台',
        role: 'member',
        entitlementId: 'ent-jm',
        canConfigure: false,
        canManageMembers: false,
        canWrite: true,
        projects: [],
      },
    ],
  }
  assert.deepEqual(
    manageableEntries(mixed).map((entry) => entry.workbench),
    ['cy'],
  )
  assert.deepEqual(manageableEntries({ workbenches: [] }), [])
})
