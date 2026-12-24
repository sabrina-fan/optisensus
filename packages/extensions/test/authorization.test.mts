import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createExtensionRegistry,
  defineExtension,
  EXTENSION_PERMISSIONS,
  object,
  string,
  type ExtensionDefinition,
} from '../src/index.mts'
import { caller, NAMESPACE, rejectsWithCode, testContext } from './support/fixtures.mts'

function voiceProvider(calls: { count: number }): ExtensionDefinition {
  return defineExtension({
    kind: 'provider',
    name: 'model.voice',
    version: '1.0.0',
    featureId: 'MP-005',
    title: '语音合成',
    workbenches: ['jm'],
    permissions: [EXTENSION_PERMISSIONS.modelInvoke, EXTENSION_PERMISSIONS.mediaRead],
    resourceClass: 'generation',
    input: { types: ['text'], schema: object({ text: string({ minLength: 1 }) }) },
    output: { types: ['audio'], schema: object({ audioId: string({ minLength: 1 }) }) },
    execute: (input) => {
      calls.count += 1
      return { audioId: `audio:${input.text}` }
    },
  })
}

const voiceTarget = { kind: 'provider', name: 'model.voice', version: '1.0.0' } as const

test('未开通工作台或缺少所需权限时不能发现也不能执行', async () => {
  const calls = { count: 0 }
  const registry = createExtensionRegistry([voiceProvider(calls)])
  const { context, probe } = testContext()

  assert.deepEqual(registry.discover(caller({ workbench: 'ic' }), { name: 'model.voice' }), [])
  const workbenchError = await rejectsWithCode(
    registry.invoke({
      target: voiceTarget,
      caller: caller({ workbench: 'ic' }),
      input: { text: '你好' },
      context,
    }),
    'EXTENSION_FORBIDDEN',
  )
  assert.equal(workbenchError.details.reason, 'workbench_not_allowed')

  const permittedOnly = caller({ workbench: 'jm', permissions: [EXTENSION_PERMISSIONS.mediaRead] })
  assert.deepEqual(registry.discover(permittedOnly, { name: 'model.voice' }), [])
  const permissionError = await rejectsWithCode(
    registry.invoke({
      target: voiceTarget,
      caller: permittedOnly,
      input: { text: '你好' },
      context,
    }),
    'EXTENSION_FORBIDDEN',
  )
  assert.equal(permissionError.details.reason, 'permission_missing')
  assert.deepEqual(permissionError.details.missingPermissions, [EXTENSION_PERMISSIONS.modelInvoke])

  assert.equal(calls.count, 0)
  assert.deepEqual(probe.registered, [])

  const jmCaller = caller({ workbench: 'jm' })
  assert.deepEqual(
    registry.discover(jmCaller, { name: 'model.voice' }).map((extension) => extension.name),
    ['model.voice'],
  )
  const result = await registry.invoke({
    target: voiceTarget,
    caller: jmCaller,
    input: { text: '你好' },
    context,
  })
  assert.deepEqual(result.output, { audioId: 'audio:你好' })
  assert.equal(calls.count, 1)
})

test('只读角色、跨命名空间与已取消执行均被拒绝', async () => {
  const calls = { count: 0 }
  const registry = createExtensionRegistry([voiceProvider(calls)])
  const jmCaller = caller({ workbench: 'jm' })
  const { context, probe } = testContext()

  const viewer = caller({ workbench: 'jm', role: 'viewer' })
  assert.deepEqual(registry.discover(viewer, { name: 'model.voice' }), [])
  const roleError = await rejectsWithCode(
    registry.invoke({ target: voiceTarget, caller: viewer, input: { text: '你好' }, context }),
    'EXTENSION_FORBIDDEN',
  )
  assert.equal(roleError.details.reason, 'role_forbidden')

  const otherNamespace = testContext({ ownerNamespace: `ns_${'b'.repeat(32)}` })
  const namespaceError = await rejectsWithCode(
    registry.invoke({
      target: voiceTarget,
      caller: jmCaller,
      input: { text: '你好' },
      context: otherNamespace.context,
    }),
    'EXTENSION_FORBIDDEN',
  )
  assert.equal(namespaceError.details.reason, 'namespace_mismatch')
  assert.deepEqual(otherNamespace.probe.registered, [])

  const controller = new AbortController()
  controller.abort()
  const aborted = testContext({ signal: controller.signal })
  await rejectsWithCode(
    registry.invoke({
      target: voiceTarget,
      caller: jmCaller,
      input: { text: '你好' },
      context: aborted.context,
    }),
    'EXTENSION_CANCELLED',
  )

  assert.equal(calls.count, 0)
  assert.deepEqual(probe.registered, [])
})

test('执行上下文限定命名空间并提供进度与资产读取接口', async () => {
  const observed: {
    taskId?: string
    attemptId?: string
    ownerNamespace?: string
    grantUrl?: string
  } = {}
  const registry = createExtensionRegistry([
    defineExtension({
      kind: 'effect',
      name: 'effect.context-probe',
      version: '1.0.0',
      featureId: 'MP-003',
      title: '上下文探针',
      workbenches: ['ic'],
      permissions: [EXTENSION_PERMISSIONS.mediaRead],
      resourceClass: 'render',
      input: { types: ['video'], schema: object({ assetVersionId: string({ minLength: 1 }) }) },
      output: { types: ['video'], schema: object({ seen: string({ minLength: 1 }) }) },
      execute: async (input, context) => {
        observed.taskId = context.taskId
        observed.attemptId = context.attemptId
        observed.ownerNamespace = context.ownerNamespace
        context.reportProgress({ percent: 50, message: '读取素材' })
        const grant = await context.readAsset(input.assetVersionId)
        observed.grantUrl = grant.url
        return { seen: `${grant.assetVersionId}:${context.ownerNamespace}` }
      },
    }),
  ])
  const { context, probe } = testContext()
  const result = await registry.invoke({
    target: { kind: 'effect', name: 'effect.context-probe', version: '1.0.0' },
    caller: caller(),
    input: { assetVersionId: 'asset-version-1' },
    context,
  })

  assert.equal(observed.taskId, 'task-synthetic-1')
  assert.equal(observed.attemptId, 'attempt-synthetic-1')
  assert.equal(observed.ownerNamespace, NAMESPACE)
  assert.equal(observed.grantUrl, 'https://assets.example.test/asset-version-1')
  assert.deepEqual(probe.progress, [{ percent: 50, message: '读取素材' }])
  assert.deepEqual(probe.assetsRead, ['asset-version-1'])
  assert.deepEqual(result.output, { seen: `asset-version-1:${NAMESPACE}` })
  assert.deepEqual(probe.registered, [{ seen: `asset-version-1:${NAMESPACE}` }])
})
