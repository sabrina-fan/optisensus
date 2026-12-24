import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TemplateCatalog, TemplateError } from '../src/templates/index.ts'
import type { JsonValue } from '../src/templates/index.ts'

const scope = { ownerNamespace: 'ns-ic-synthetic', workbench: 'ic' as const }
const cyScope = { ownerNamespace: 'ns-cy-synthetic', workbench: 'cy' as const }
const jmScope = { ownerNamespace: 'ns-jm-synthetic', workbench: 'jm' as const }
type MutableSnapshot = { nodes: string[]; nested: { quality: number } }

function errorCode(code: string) {
  return (error: unknown) => error instanceof TemplateError && error.code === code
}

function createSameNamedTemplates(catalog: TemplateCatalog) {
  const workflow = catalog.create({
    scope,
    kind: 'workflow',
    name: '同名模板',
    snapshot: { nodes: ['script'] },
  })
  const style = catalog.create({
    scope: cyScope,
    kind: 'editing-style',
    name: '同名模板',
    snapshot: { durationMs: 3000 },
  })
  const narration = catalog.create({
    scope: jmScope,
    kind: 'narration',
    name: '同名模板',
    snapshot: { text: '口播原稿' },
  })
  return { workflow, style, narration }
}

test('更新同名模板生成新版本，已锁定版本仍返回原快照', () => {
  const catalog = new TemplateCatalog()
  const first = catalog.create({
    scope,
    kind: 'workflow',
    name: '分镜流程',
    snapshot: { nodes: ['script'], version: 1 },
  })
  const second = catalog.update({
    scope,
    kind: 'workflow',
    templateId: first.templateId,
    expectedVersion: 1,
    snapshot: { nodes: ['script', 'image'], version: 1 },
  })

  assert.equal(first.version, 1)
  assert.equal(second.version, 2)
  assert.deepEqual(
    catalog.read({ scope, kind: 'workflow', templateId: first.templateId, version: 1 }).snapshot,
    { nodes: ['script'], version: 1 },
  )
  assert.deepEqual(
    catalog.read({ scope, kind: 'workflow', templateId: first.templateId, version: 2 }).snapshot,
    { nodes: ['script', 'image'], version: 1 },
  )
})

test('复制模板生成独立版本，后续更新互不影响', () => {
  const catalog = new TemplateCatalog()
  const original = catalog.create({
    scope,
    kind: 'workflow',
    name: '分镜流程',
    snapshot: { nodes: ['script'] },
  })
  const copy = catalog.copy({
    scope,
    kind: 'workflow',
    sourceTemplateId: original.templateId,
    sourceVersion: 1,
    name: '分镜流程副本',
  })

  assert.notEqual(copy.templateId, original.templateId)
  assert.equal(copy.version, 1)
  assert.equal(copy.snapshotHash, original.snapshotHash)

  catalog.update({
    scope,
    kind: 'workflow',
    templateId: original.templateId,
    expectedVersion: 1,
    snapshot: { nodes: ['script', 'voice'] },
  })
  catalog.update({
    scope,
    kind: 'workflow',
    templateId: copy.templateId,
    expectedVersion: 1,
    snapshot: { nodes: ['script', 'image'] },
  })

  assert.deepEqual(
    catalog.read({ scope, kind: 'workflow', templateId: original.templateId, version: 2 }).snapshot,
    { nodes: ['script', 'voice'] },
  )
  assert.deepEqual(
    catalog.read({ scope, kind: 'workflow', templateId: copy.templateId, version: 2 }).snapshot,
    { nodes: ['script', 'image'] },
  )
})

test('三类模板可同名并存，跨类型访问和错配类型不能覆盖', () => {
  const catalog = new TemplateCatalog()
  const { workflow, style, narration } = createSameNamedTemplates(catalog)

  catalog.update({
    scope,
    kind: 'workflow',
    templateId: workflow.templateId,
    expectedVersion: 1,
    snapshot: { nodes: ['script', 'image'] },
  })
  assert.deepEqual(
    catalog.read({
      scope: cyScope,
      kind: 'editing-style',
      templateId: style.templateId,
      version: 1,
    }).snapshot,
    { durationMs: 3000 },
  )
  assert.deepEqual(
    catalog.read({
      scope: jmScope,
      kind: 'narration',
      templateId: narration.templateId,
      version: 1,
    }).snapshot,
    { text: '口播原稿' },
  )
  assert.throws(
    () =>
      catalog.read({
        scope,
        kind: 'editing-style',
        templateId: style.templateId,
        version: 1,
      }),
    errorCode('TEMPLATE_NOT_FOUND'),
  )
  assert.throws(
    () =>
      catalog.create({
        scope,
        kind: 'narration',
        name: '错配类型',
        snapshot: { text: '不可写' },
      }),
    errorCode('TEMPLATE_KIND_MISMATCH'),
  )
})

test('停用模板后已锁定历史版本仍可读取，新任务不能继续选用', () => {
  const catalog = new TemplateCatalog()
  const created = catalog.create({
    scope,
    kind: 'workflow',
    name: '待停用流程',
    snapshot: { nodes: ['script'] },
  })
  catalog.update({
    scope,
    kind: 'workflow',
    templateId: created.templateId,
    expectedVersion: 1,
    snapshot: { nodes: ['script', 'image'] },
  })
  const retired = catalog.retire({
    scope,
    kind: 'workflow',
    templateId: created.templateId,
    expectedVersion: 2,
  })

  assert.equal(retired.status, 'retired')
  assert.equal(retired.latestVersion, 2)
  assert.deepEqual(
    catalog.read({
      scope,
      kind: 'workflow',
      templateId: created.templateId,
      version: 1,
    }).snapshot,
    { nodes: ['script'] },
  )
  assert.throws(
    () =>
      catalog.read({
        scope,
        kind: 'workflow',
        templateId: created.templateId,
        version: 2,
        purpose: 'new-run',
      }),
    errorCode('TEMPLATE_RETIRED'),
  )
  assert.throws(
    () =>
      catalog.update({
        scope,
        kind: 'workflow',
        templateId: created.templateId,
        expectedVersion: 2,
        snapshot: { nodes: ['script', 'video'] },
      }),
    errorCode('TEMPLATE_RETIRED'),
  )
})

test('模板列表按命名空间和类型隔离，默认隐藏停用项', () => {
  const catalog = new TemplateCatalog()
  const active = catalog.create({
    scope,
    kind: 'workflow',
    name: '启用流程',
    snapshot: { nodes: ['script'] },
  })
  const retired = catalog.create({
    scope,
    kind: 'workflow',
    name: '停用流程',
    snapshot: { nodes: ['image'] },
  })
  catalog.retire({
    scope,
    kind: 'workflow',
    templateId: retired.templateId,
    expectedVersion: 1,
  })
  catalog.create({
    scope: { ownerNamespace: 'ns-other', workbench: 'ic' },
    kind: 'workflow',
    name: '其他空间流程',
    snapshot: { nodes: ['video'] },
  })

  assert.deepEqual(
    catalog.list({ scope, kind: 'workflow' }).map((item) => item.templateId),
    [active.templateId],
  )
  assert.deepEqual(
    catalog.list({ scope, kind: 'workflow', includeRetired: true }).map((item) => item.name),
    ['启用流程', '停用流程'],
  )
  assert.equal(catalog.list({ scope: cyScope, kind: 'editing-style' }).length, 0)
})

test('活动模板重名被拒绝，停用后可用同名重新创建', () => {
  const catalog = new TemplateCatalog()
  const first = catalog.create({
    scope,
    kind: 'workflow',
    name: '复用名称',
    snapshot: { nodes: ['script'] },
  })

  assert.throws(
    () =>
      catalog.create({
        scope,
        kind: 'workflow',
        name: '复用名称',
        snapshot: { nodes: ['image'] },
      }),
    errorCode('TEMPLATE_NAME_CONFLICT'),
  )
  catalog.retire({
    scope,
    kind: 'workflow',
    templateId: first.templateId,
    expectedVersion: 1,
  })
  const replacement = catalog.create({
    scope,
    kind: 'workflow',
    name: '复用名称',
    snapshot: { nodes: ['video'] },
  })

  assert.notEqual(replacement.templateId, first.templateId)
  assert.deepEqual(
    catalog.read({
      scope,
      kind: 'workflow',
      templateId: first.templateId,
      version: 1,
    }).snapshot,
    { nodes: ['script'] },
  )
})

test('内容相同的快照不受对象键顺序影响，可复用同一摘要', () => {
  const catalog = new TemplateCatalog()
  const first = catalog.create({
    scope,
    kind: 'workflow',
    name: '摘要流程甲',
    snapshot: { b: 2, a: { y: true, x: 'same' }, list: [1, 2] },
  })
  const second = catalog.create({
    scope,
    kind: 'workflow',
    name: '摘要流程乙',
    snapshot: { list: [1, 2], a: { x: 'same', y: true }, b: 2 },
  })

  assert.equal(first.snapshotHash, second.snapshotHash)
  assert.equal(first.snapshotHash.length, 64)
})

test('模板快照拒绝非 JSON 值、非有限数和循环引用', () => {
  const catalog = new TemplateCatalog()
  const cyclic: { self?: unknown } = {}
  cyclic.self = cyclic
  const invalid = [
    { nested: undefined },
    { score: Number.NaN },
    { score: Number.POSITIVE_INFINITY },
    { cyclic },
  ]

  for (const [index, snapshot] of invalid.entries()) {
    assert.throws(
      () =>
        catalog.create({
          scope,
          kind: 'workflow',
          name: `非法快照-${index}`,
          snapshot: snapshot as JsonValue,
        }),
      errorCode('INVALID_TEMPLATE_SNAPSHOT'),
      String(index),
    )
  }
})

test('调用者修改输入或返回值不会改写已保存的快照', () => {
  const catalog = new TemplateCatalog()
  const input = { nodes: ['script'], nested: { quality: 80 } }
  const created = catalog.create({
    scope,
    kind: 'workflow',
    name: '不可变流程',
    snapshot: input,
  })
  input.nodes.push('mutated-after-create')
  const createdSnapshot = created.snapshot as unknown as MutableSnapshot
  createdSnapshot.nested.quality = 1

  const read = catalog.read({
    scope,
    kind: 'workflow',
    templateId: created.templateId,
    version: 1,
  })
  assert.deepEqual(read.snapshot, { nodes: ['script'], nested: { quality: 80 } })

  const readSnapshot = read.snapshot as unknown as MutableSnapshot
  readSnapshot.nodes.push('mutated-after-read')
  assert.deepEqual(
    catalog.read({
      scope,
      kind: 'workflow',
      templateId: created.templateId,
      version: 1,
    }).snapshot,
    { nodes: ['script'], nested: { quality: 80 } },
  )
})

test('过期版本写入失败，跨命名空间读取返回不存在', () => {
  const catalog = new TemplateCatalog()
  const created = catalog.create({
    scope,
    kind: 'workflow',
    name: '并发流程',
    snapshot: { nodes: ['script'] },
  })
  catalog.update({
    scope,
    kind: 'workflow',
    templateId: created.templateId,
    expectedVersion: 1,
    snapshot: { nodes: ['script', 'image'] },
  })

  assert.throws(
    () =>
      catalog.update({
        scope,
        kind: 'workflow',
        templateId: created.templateId,
        expectedVersion: 1,
        snapshot: { nodes: ['stale'] },
      }),
    errorCode('TEMPLATE_VERSION_CONFLICT'),
  )
  assert.throws(
    () =>
      catalog.read({
        scope: { ownerNamespace: 'ns-other', workbench: 'ic' },
        kind: 'workflow',
        templateId: created.templateId,
        version: 2,
      }),
    errorCode('TEMPLATE_NOT_FOUND'),
  )
  assert.deepEqual(
    catalog.read({
      scope,
      kind: 'workflow',
      templateId: created.templateId,
      version: 2,
    }).snapshot,
    { nodes: ['script', 'image'] },
  )
})
