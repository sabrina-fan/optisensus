import assert from 'node:assert/strict'
import { test } from 'node:test'
import { creationLinks, workspaceTools } from '../app/workbench/[workbench]/project-links.ts'
import {
  buildShellNavigation,
  overviewNavigationKey,
  workbenchNavigationKey,
} from '../lib/shell-navigation.ts'
import { selectToolWorkspaces } from '../lib/ic-tool-workspaces.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../lib/workbench-access.ts'
import type { WorkspaceEntry } from '../lib/workbench-model.ts'

const workspaces: WorkspaceEntry[] = [
  {
    id: 'ws-multi',
    name: '多工作台空间',
    workbenches: [
      {
        workbench: 'ic',
        label: 'IC 灵感工作台',
        role: 'member',
        entitlementId: 'ent-ic',
        canConfigure: false,
        canManageMembers: false,
        canWrite: true,
        projects: [
          { id: 'p-ic', name: '项目 A', version: 1, updatedAt: '2026-01-01T00:00:00.000Z', canWrite: true },
        ],
      },
      {
        workbench: 'cy',
        label: 'CY 创作工作台',
        role: 'viewer',
        entitlementId: 'ent-cy',
        canConfigure: false,
        canManageMembers: false,
        canWrite: false,
        projects: [],
      },
      {
        workbench: 'jm',
        label: 'JM 矩阵工作台',
        role: 'member',
        entitlementId: 'ent-jm',
        canConfigure: false,
        canManageMembers: false,
        canWrite: true,
        projects: [],
      },
    ],
  },
  {
    id: 'ws/unsafe id',
    name: '仅有空间',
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
    roleLabel: '逐台授权',
    workbenches: [
      {
        key: workbenchNavigationKey('ws-multi', 'ic'),
        label: 'IC 灵感工作台',
        href: '/workbench/ic?workspaceId=ws-multi',
        meta: '普通用户',
      },
      {
        key: workbenchNavigationKey('ws-multi', 'cy'),
        label: 'CY 创作工作台',
        href: '/workbench/cy?workspaceId=ws-multi',
        meta: '只读用户',
      },
      {
        key: workbenchNavigationKey('ws-multi', 'jm'),
        label: 'JM 矩阵工作台',
        href: '/workbench/jm?workspaceId=ws-multi',
        meta: '普通用户',
      },
    ],
  })
  assert.equal(empty.roleLabel, '逐台授权')
  assert.deepEqual(empty.workbenches, [])
  assert.equal(overviewNavigationKey(), 'overview')
  assert.notEqual(workbenchNavigationKey('ws-multi', 'ic'), workbenchNavigationKey('ws-multi', 'cy'))
})

test('导航构建不依赖产品名分支，未授权的数据不会凭空出现在配置中', () => {
  const custom = buildShellNavigation([
    {
      id: 'ws-custom',
      name: '自定义空间',
      workbenches: [
        {
          workbench: 'jm',
          label: '任意配置名称',
          role: 'viewer',
          entitlementId: 'ent-jm',
          canConfigure: false,
          canManageMembers: false,
          canWrite: false,
          projects: [],
        },
      ],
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
      workbenches: [
        {
          workbench: 'ic',
          label: '空间命名',
          role: 'member',
          entitlementId: 'ent-ic',
          canConfigure: false,
          canManageMembers: false,
          canWrite: true,
          projects: [],
        },
      ],
    },
  ])
  assert.equal(encoded[0]?.workbenches[0]?.href, '/workbench/ic?workspaceId=ws%20with%20space')
  assert.deepEqual(buildShellNavigation([]), [])
})

test('CY 项目入口绑定当前空间和项目，不直接挂载审批、单次修订或素材预览', () => {
  const links = creationLinks('cy', 'ws &1', 'p/a?#')
  assert.deepEqual(
    links.map((link) => link.href),
    ['editor', 'history', 'reference-proposals', 'script-pairing', 'manuscript', 'animation'].map(
      (path) => `/workbench/cy/projects/p%2Fa%3F%23/${path}?workspaceId=ws%20%261`,
    ),
  )
  assert.deepEqual(workspaceTools('cy', 'ws:2'), [])
})

test('IC 将当前空间工具和项目路由分开，不给 JM 补造创作入口', () => {
  assert.deepEqual(
    workspaceTools('ic', 'ws:2').map((link) => link.href),
    [
      '/ic-001/canvas?workspaceId=ws%3A2',
      '/ic-007/image?workspaceId=ws%3A2',
      '/ic-015/remake?workspaceId=ws%3A2',
    ],
  )
  assert.deepEqual(
    creationLinks('ic', 'ws-2', 'p-2').map((link) => link.href),
    [
      '/workbench/ic/projects/p-2/hypit?workspaceId=ws-2',
      '/workbench/ic/projects/p-2/script-video?workspaceId=ws-2',
      '/workbench/ic/projects/p-2/popost?workspaceId=ws-2',
    ],
  )
  assert.deepEqual(workspaceTools('jm', 'ws:2'), [])
  assert.deepEqual(creationLinks('jm', 'ws-2', 'p-2'), [])
})

test('缺少工作空间或项目时不生成项目创作链接', () => {
  for (const bench of ['ic', 'cy'] as const) {
    assert.deepEqual(creationLinks(bench, '', 'p'), [])
    assert.deepEqual(creationLinks(bench, 'ws', ''), [])
  }
})

test('从总览选择只读空间后按该空间构建入口，撤权后不回退到其他同名工作台', async (t) => {
  const workspace = { id: 'ws:viewer', name: '只读空间' }
  const project = { id: 'prj-view', name: '只读项目', version: 1, updatedAt: '2026-01-01', canWrite: false }
  const entry = {
    workbench: 'ic',
    label: 'IC 工作台',
    role: 'viewer',
    entitlementId: 'ent-ic',
    canConfigure: false,
    canManageMembers: false,
    canWrite: false,
    projects: [project],
  } as const
  const detail = { ...entry, workspace, role: 'viewer', status: 'ok' }
  const listed = {
    status: 'ok',
    workspaces: [workspaces[0], { ...workspace, role: 'viewer', workbenches: [entry] }],
  }
  let revoked = false
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = new URL(url).pathname
    if (path === '/v1/workbench/workbenches') return Response.json(listed)
    if (path === '/v1/workbench/workspaces/ws%3Aviewer/workbenches/ic/projects' && !revoked) {
      return Response.json(detail)
    }
    return Response.json({ code: 'WORKBENCH_FORBIDDEN' }, { status: 403 })
  })
  const base = 'https://synthetic.invalid'
  const overview = await loadWorkspaceList(base, 'synthetic')
  assert.equal(overview.kind, 'data')
  const link = buildShellNavigation(overview.data).find((group) => group.id === workspace.id)?.workbenches[0]
  assert.ok(link)
  const url = new URL(link.href, base)
  assert.equal(url.pathname, '/workbench/ic')
  const workspaceId = url.searchParams.get('workspaceId')
  assert.ok(workspaceId)
  const load = () => loadWorkbenchAccess(base, 'synthetic', 'ic', workspaceId)
  const result = await load()
  assert.equal(result.kind, 'data')
  const [selected] = result.data.projects
  assert.ok(selected)
  assert.equal(selected.canWrite, false)
  const links = creationLinks(result.data.workbench, result.data.workspace.id, selected.id)
  assert.deepEqual(
    links.map((link) => link.href),
    [
      '/workbench/ic/projects/prj-view/hypit?workspaceId=ws%3Aviewer',
      '/workbench/ic/projects/prj-view/script-video?workspaceId=ws%3Aviewer',
      '/workbench/ic/projects/prj-view/popost?workspaceId=ws%3Aviewer',
    ],
  )
  revoked = true
  assert.deepEqual(await load(), { kind: 'denied' })
})

test('IC 旧入口保留所有授权空间，指定空间不会回退，重复参数不选中任何空间', () => {
  const options = [{ id: 'ws:1' }, { id: 'ws:2' }]
  assert.deepEqual(selectToolWorkspaces(options, undefined), options)
  assert.deepEqual(selectToolWorkspaces(options, 'ws:2'), [options[1]])
  for (const value of ['', 'ws:3', ['ws:1', 'ws:2']]) {
    assert.deepEqual(selectToolWorkspaces(options, value), [])
  }
  assert.deepEqual(workspaceTools('ic', ''), [])
})
