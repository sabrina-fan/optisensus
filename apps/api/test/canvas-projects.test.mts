import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CanvasError, CanvasProjectStore, createEmptyCanvasDocument } from '../src/canvas/index.ts'
import type { CanvasDocument, CanvasErrorCode, CanvasProject, CanvasScope } from '../src/canvas/index.ts'

const scopeA: CanvasScope = {
  workspaceId: 'ws_a',
  workbench: 'ic',
  ownerNamespace: `ns_${'a'.repeat(32)}`,
}
const scopeB: CanvasScope = {
  workspaceId: 'ws_a',
  workbench: 'ic',
  ownerNamespace: `ns_${'b'.repeat(32)}`,
}
const scopeWorkspaceB: CanvasScope = {
  workspaceId: 'ws_b',
  workbench: 'ic',
  ownerNamespace: scopeA.ownerNamespace,
}
const scopeCy: CanvasScope = {
  workspaceId: 'ws_a',
  workbench: 'cy',
  ownerNamespace: scopeA.ownerNamespace,
}
const scopeJm: CanvasScope = {
  workspaceId: 'ws_a',
  workbench: 'jm',
  ownerNamespace: scopeA.ownerNamespace,
}

function makeStore(): CanvasProjectStore {
  let clock = 0
  let serial = 0
  return new CanvasProjectStore({
    now: () => new Date(Date.UTC(2026, 11, 24, 0, 0, clock++)).toISOString(),
    nextId: () => `prj_test_${String(++serial).padStart(3, '0')}`,
  })
}

function errorCode(code: CanvasErrorCode) {
  return (error: unknown) => error instanceof CanvasError && error.code === code
}

function expectCode(run: () => unknown, code: CanvasErrorCode): void {
  assert.throws(run, errorCode(code))
}

function documentWithText(text: string): CanvasDocument {
  const doc = createEmptyCanvasDocument()
  doc.nodes.push({
    id: 'text-1',
    type: 'text',
    title: text,
    position: { x: 10, y: 20 },
    width: 340,
    height: 240,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'text' },
      { id: 'out', direction: 'output', mediaType: 'text' },
    ],
    metadata: { content: text, status: 'success', fontSize: 14 },
  })
  return doc
}

test('独立新建返回版本 1，默认空文档与调用方副本相互隔离', () => {
  const store = makeStore()
  const empty = store.create({ scope: scopeA, name: '空画布' })
  assert.equal(empty.version, 1)
  assert.equal(empty.status, 'active')
  assert.equal(empty.deletedAt, null)
  assert.equal(empty.document.autoTitlePending, true)
  assert.deepEqual(empty.document, createEmptyCanvasDocument())
  const input = documentWithText('输入文档')
  const created = store.create({ scope: scopeA, name: '文本画布', document: input })
  input.nodes[0]!.title = '已改输入'
  const reopened = store.open({ scope: scopeA, projectId: created.id })
  assert.deepEqual(reopened.document, created.document)
  assert.equal(reopened.document.nodes[0]!.title, '输入文档')
  reopened.document.nodes.length = 0
  assert.equal(store.open({ scope: scopeA, projectId: created.id }).document.nodes.length, 1)
})

test('同名画布相互独立，列表仅显示当前命名空间与工作空间', () => {
  const store = makeStore()
  const first = store.create({ scope: scopeA, name: '同名画布', document: documentWithText('甲') })
  const second = store.create({ scope: scopeA, name: '同名画布', document: documentWithText('乙') })
  assert.notEqual(first.id, second.id)
  assert.notEqual(first.createdAt, second.createdAt)
  const listed = store.list({ scope: scopeA })
  assert.deepEqual(
    listed.map((item) => [item.id, item.name, item.version]),
    [
      [first.id, '同名画布', 1],
      [second.id, '同名画布', 1],
    ],
  )
  assert.equal(store.open({ scope: scopeA, projectId: second.id }).document.nodes[0]!.title, '乙')
  const otherNs = store.create({ scope: scopeB, name: '同名画布', document: documentWithText('丙') })
  const otherWs = store.create({ scope: scopeWorkspaceB, name: '同名画布', document: documentWithText('丁') })
  assert.equal(new Set([first.id, second.id, otherNs.id, otherWs.id]).size, 4)
  assert.deepEqual(
    store.list({ scope: scopeB }).map((item) => item.id),
    [otherNs.id],
  )
  assert.deepEqual(
    store.list({ scope: scopeWorkspaceB }).map((item) => item.id),
    [otherWs.id],
  )
  assert.equal(store.list({ scope: scopeA }).length, 2)
})

test('跨命名空间、工作空间和工作台不能读写画布', () => {
  const store = makeStore()
  const original = store.create({
    scope: scopeA,
    name: '受保护画布',
    document: documentWithText('原始'),
  })
  const before = store.open({ scope: scopeA, projectId: original.id })
  for (const scope of [scopeB, scopeWorkspaceB]) {
    expectCode(() => store.open({ scope, projectId: original.id }), 'CANVAS_PROJECT_NOT_FOUND')
    expectCode(
      () => store.rename({ scope, projectId: original.id, expectedVersion: 1, name: '改写' }),
      'CANVAS_PROJECT_NOT_FOUND',
    )
    expectCode(
      () =>
        store.saveDocument({
          scope,
          projectId: original.id,
          expectedVersion: 1,
          document: createEmptyCanvasDocument(),
        }),
      'CANVAS_PROJECT_NOT_FOUND',
    )
    expectCode(
      () => store.copy({ scope, projectId: original.id, expectedVersion: 1, name: '副本' }),
      'CANVAS_PROJECT_NOT_FOUND',
    )
    expectCode(
      () => store.softDelete({ scope, projectId: original.id, expectedVersion: 1 }),
      'CANVAS_PROJECT_NOT_FOUND',
    )
    assert.deepEqual(store.list({ scope }), [])
  }
  for (const scope of [scopeCy, scopeJm]) {
    expectCode(() => store.create({ scope, name: '越权画布' }), 'CANVAS_WORKBENCH_FORBIDDEN')
    expectCode(() => store.list({ scope }), 'CANVAS_WORKBENCH_FORBIDDEN')
    expectCode(() => store.open({ scope, projectId: original.id }), 'CANVAS_WORKBENCH_FORBIDDEN')
    expectCode(
      () => store.softDelete({ scope, projectId: original.id, expectedVersion: 1 }),
      'CANVAS_WORKBENCH_FORBIDDEN',
    )
  }
  assert.deepEqual(store.open({ scope: scopeA, projectId: original.id }), before)
  assert.equal(store.list({ scope: scopeA }).length, 1)
})

function assertRenameAndConflicts(store: CanvasProjectStore, created: CanvasProject) {
  const renamed = store.rename({
    scope: scopeA,
    projectId: created.id,
    expectedVersion: 1,
    name: '改名',
  })
  assert.equal(renamed.name, '改名')
  assert.equal(renamed.version, 2)
  assert.equal(renamed.document.autoTitlePending, false)
  assert.notEqual(renamed.updatedAt, created.updatedAt)
  expectCode(
    () => store.rename({ scope: scopeA, projectId: created.id, expectedVersion: 1, name: '过期' }),
    'CANVAS_VERSION_CONFLICT',
  )
  expectCode(
    () => store.rename({ scope: scopeA, projectId: created.id, expectedVersion: 2, name: '   ' }),
    'INVALID_CANVAS_INPUT',
  )
}

test('改名与保存文档按乐观版本递增，冲突或非法文档不改变原记录', () => {
  const store = makeStore()
  const created = store.create({
    scope: scopeA,
    name: '初稿',
    document: documentWithText('第一版'),
  })
  assertRenameAndConflicts(store, created)
  const saved = store.saveDocument({
    scope: scopeA,
    projectId: created.id,
    expectedVersion: 2,
    document: documentWithText('第二版'),
  })
  assert.equal(saved.version, 3)
  assert.equal(saved.name, '改名')
  assert.equal(saved.document.autoTitlePending, false)
  assert.equal(saved.document.nodes[0]!.title, '第二版')
  expectCode(
    () =>
      store.saveDocument({
        scope: scopeA,
        projectId: created.id,
        expectedVersion: 2,
        document: documentWithText('过期写入'),
      }),
    'CANVAS_VERSION_CONFLICT',
  )
  const broken = { ...documentWithText('损坏'), nodes: 'bad' }
  expectCode(
    () =>
      store.saveDocument({
        scope: scopeA,
        projectId: created.id,
        expectedVersion: 3,
        document: broken,
      }),
    'INVALID_CANVAS_DOCUMENT',
  )
  const reopened = store.open({ scope: scopeA, projectId: created.id })
  assert.equal(reopened.version, 3)
  assert.equal(reopened.name, '改名')
  assert.equal(reopened.document.nodes[0]!.title, '第二版')
})

test('复制副本与删除副本均不改变同名原件', () => {
  const store = makeStore()
  const original = store.create({
    scope: scopeA,
    name: '同名画布',
    document: documentWithText('原件'),
  })
  const copy = store.copy({
    scope: scopeA,
    projectId: original.id,
    expectedVersion: 1,
    name: '同名画布',
  })
  assert.notEqual(copy.id, original.id)
  assert.equal(copy.version, 1)
  assert.equal(copy.document.autoTitlePending, false)
  assert.deepEqual(copy.document, { ...original.document, autoTitlePending: false })
  const renamedCopy = store.rename({
    scope: scopeA,
    projectId: copy.id,
    expectedVersion: 1,
    name: '副本改名',
  })
  assert.equal(renamedCopy.version, 2)
  const originalAfterCopy = store.open({ scope: scopeA, projectId: original.id })
  assert.deepEqual(originalAfterCopy, original)
  const savedCopy = store.saveDocument({
    scope: scopeA,
    projectId: copy.id,
    expectedVersion: 2,
    document: documentWithText('副本内容'),
  })
  const deleted = store.softDelete({
    scope: scopeA,
    projectId: copy.id,
    expectedVersion: savedCopy.version,
  })
  assert.equal(deleted.status, 'deleted')
  assert.equal(deleted.version, 4)
  assert.notEqual(deleted.deletedAt, null)
  assert.deepEqual(store.open({ scope: scopeA, projectId: original.id }), originalAfterCopy)
  const active = store.list({ scope: scopeA })
  assert.deepEqual(
    active.map((item) => [item.id, item.name, item.version]),
    [[original.id, '同名画布', 1]],
  )
  const tombstones = store.list({ scope: scopeA, includeDeleted: true })
  assert.deepEqual(
    tombstones.map((item) => [item.id, item.status]),
    [
      [original.id, 'active'],
      [copy.id, 'deleted'],
    ],
  )
})

test('软删除保留墓碑，过期版本、重复删除和无效输入被拒绝', () => {
  const store = makeStore()
  const project = store.create({ scope: scopeA, name: '待删除' })
  expectCode(
    () => store.copy({ scope: scopeA, projectId: project.id, expectedVersion: 2, name: '副本' }),
    'CANVAS_VERSION_CONFLICT',
  )
  assert.equal(store.list({ scope: scopeA }).length, 1)
  const deleted = store.softDelete({ scope: scopeA, projectId: project.id, expectedVersion: 1 })
  assert.equal(deleted.status, 'deleted')
  assert.equal(deleted.version, 2)
  expectCode(() => store.open({ scope: scopeA, projectId: project.id }), 'CANVAS_PROJECT_NOT_FOUND')
  expectCode(
    () => store.rename({ scope: scopeA, projectId: project.id, expectedVersion: 2, name: '复活' }),
    'CANVAS_PROJECT_NOT_FOUND',
  )
  expectCode(
    () => store.copy({ scope: scopeA, projectId: project.id, expectedVersion: 2, name: '副本' }),
    'CANVAS_PROJECT_NOT_FOUND',
  )
  expectCode(
    () => store.softDelete({ scope: scopeA, projectId: project.id, expectedVersion: 2 }),
    'CANVAS_PROJECT_NOT_FOUND',
  )
  const tombstones = store.list({ scope: scopeA, includeDeleted: true })
  assert.equal(tombstones.length, 1)
  assert.equal(tombstones[0]!.deletedAt, deleted.deletedAt)
  assert.deepEqual(store.list({ scope: scopeA }), [])
  expectCode(
    () => store.create({ scope: { ...scopeA, ownerNamespace: 'bad namespace' }, name: '非法' }),
    'INVALID_CANVAS_INPUT',
  )
  expectCode(() => store.create({ scope: scopeA, name: '  ' }), 'INVALID_CANVAS_INPUT')
  expectCode(
    () => store.create({ scope: scopeA, name: '非法文档', document: { nodes: 'bad' } }),
    'INVALID_CANVAS_DOCUMENT',
  )
  expectCode(
    () => store.list({ scope: scopeA, includeDeleted: 'yes' as unknown as boolean }),
    'INVALID_CANVAS_INPUT',
  )
  assert.equal(store.list({ scope: scopeA, includeDeleted: true }).length, 1)
})
