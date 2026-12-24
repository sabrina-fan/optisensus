import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildShellNavigation,
  overviewNavigationKey,
  workbenchNavigationKey,
} from '../lib/shell-navigation.ts'
import type { WorkspaceEntry } from '../lib/workbench-model.ts'

const workspaces: WorkspaceEntry[] = [
  {
    id: 'ws-multi',
    name: '多工作台空间',
    role: 'owner',
    workbenches: [
      {
        workbench: 'ic',
        label: 'IC 灵感工作台',
        canWrite: true,
        projects: [
          { id: 'p-ic', name: '项目 A', version: 1, updatedAt: '2026-01-01T00:00:00.000Z', canWrite: true },
        ],
      },
      {
        workbench: 'cy',
        label: 'CY 创作工作台',
        canWrite: false,
        projects: [],
      },
      {
        workbench: 'jm',
        label: 'JM 矩阵工作台',
        canWrite: true,
        projects: [],
      },
    ],
  },
  {
    id: 'ws/unsafe id',
    name: '仅有空间',
    role: 'viewer',
    workbenches: [],
  },
]

test('工作台导航仅映射已授权工作区数据，并按配置输出标签与编码链接', () => {
  const groups = buildShellNavigation(workspaces)
  assert.equal(groups.length, 2)
  const [multi, empty] = groups
  assert.ok(multi && empty)
  assert.deepEqual(multi, {
    id: 'ws-multi',
    name: '多工作台空间',
    roleLabel: '所有者',
    workbenches: [
      {
        key: workbenchNavigationKey('ws-multi', 'ic'),
        label: 'IC 灵感工作台',
        href: '/workbench/ic?workspaceId=ws-multi',
        meta: '可读写',
      },
      {
        key: workbenchNavigationKey('ws-multi', 'cy'),
        label: 'CY 创作工作台',
        href: '/workbench/cy?workspaceId=ws-multi',
        meta: '只读',
      },
      {
        key: workbenchNavigationKey('ws-multi', 'jm'),
        label: 'JM 矩阵工作台',
        href: '/workbench/jm?workspaceId=ws-multi',
        meta: '可读写',
      },
    ],
  })
  assert.equal(empty.roleLabel, '查看者')
  assert.deepEqual(empty.workbenches, [])
  assert.equal(overviewNavigationKey(), 'overview')
  assert.notEqual(workbenchNavigationKey('ws-multi', 'ic'), workbenchNavigationKey('ws-multi', 'cy'))
})

test('导航构建不依赖产品名分支，未授权的数据不会凭空出现在配置中', () => {
  const custom = buildShellNavigation([
    {
      id: 'ws-custom',
      name: '自定义空间',
      role: 'member',
      workbenches: [{ workbench: 'jm', label: '任意配置名称', canWrite: false, projects: [] }],
    },
  ])
  assert.equal(custom[0]?.workbenches[0]?.label, '任意配置名称')
  assert.equal(custom[0]?.workbenches.length, 1)
  assert.equal(JSON.stringify(custom).includes('IC 灵感工作台'), false)
  assert.equal(JSON.stringify(custom).includes('CY 创作工作台'), false)
  assert.equal(JSON.stringify(custom).includes('JM 矩阵工作台'), false)
  const encoded = buildShellNavigation([
    {
      id: 'ws with space',
      name: '编码空间',
      role: 'owner',
      workbenches: [{ workbench: 'ic', label: '空间命名', canWrite: true, projects: [] }],
    },
  ])
  assert.equal(encoded[0]?.workbenches[0]?.href, '/workbench/ic?workspaceId=ws%20with%20space')
  assert.deepEqual(buildShellNavigation([]), [])
})
