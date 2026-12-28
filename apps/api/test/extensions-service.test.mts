import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ExtensionError } from '@optisensus/extensions'
import { AccessError } from '../src/access-policy.ts'
import {
  createExtensionServiceFixture,
  grayscaleEffect,
  historyExporter,
  invalidGrayscaleEffect,
  invalidOutputEffect,
  namespaceEffect,
  permissionEffect,
  probeEffect,
  type ExtensionScopeSeed,
} from './support/extensions-service-fixtures.mts'

const ownerScope: ExtensionScopeSeed = {
  userId: 'user-owner',
  workspaceId: 'ws_a',
  workbench: 'ic',
  ownerNamespace: 'ns_owner_ic',
  role: 'admin',
}

const multiIcScope: ExtensionScopeSeed = {
  userId: 'user-multi',
  workspaceId: 'ws_multi',
  workbench: 'ic',
  ownerNamespace: 'ns_multi_ic',
  role: 'admin',
}

const multiCyScope: ExtensionScopeSeed = {
  userId: 'user-multi',
  workspaceId: 'ws_multi',
  workbench: 'cy',
  ownerNamespace: 'ns_multi_cy',
  role: 'admin',
}

const viewerScope: ExtensionScopeSeed = {
  userId: 'user-viewer',
  workspaceId: 'ws_view',
  workbench: 'ic',
  ownerNamespace: 'ns_view_ic',
  role: 'viewer',
}

type ExtensionListBody = {
  status: string
  workbench: string
  role: string
  canWrite: boolean
  extensions: Record<string, unknown>[]
}

type InvokeBody = {
  status: string
  output: unknown
  outputRef: { outputId: string }
  extension: { name: string; version: string }
}

function errorWithCode(code: string) {
  return (error: unknown) => error instanceof ExtensionError && error.code === code
}

function accessErrorWithCode(code: string) {
  return (error: unknown) => error instanceof AccessError && error.code === code
}

function extensionError(error: unknown, code: string): ExtensionError {
  assert.ok(error instanceof ExtensionError, '应抛出 ExtensionError')
  assert.equal(error.code, code)
  return error
}

function accessError(error: unknown, code: string): AccessError {
  assert.ok(error instanceof AccessError, '应抛出 AccessError')
  assert.equal(error.code, code)
  return error
}

async function listExtensions(
  service: ReturnType<typeof createExtensionServiceFixture>['service'],
  workspaceId: string,
  workbench: string,
  cookie: string,
  query: Record<string, string> = {},
): Promise<ExtensionListBody> {
  const result = await service.discover(workspaceId, workbench, query, cookie)
  assert.equal(result.status, 200)
  return result.body as ExtensionListBody
}

async function invokeExtension(
  service: ReturnType<typeof createExtensionServiceFixture>['service'],
  input: {
    workspaceId?: string
    workbench?: string
    cookie: string
    target: { kind: string; name: string; version: string }
    body: unknown
  },
): Promise<InvokeBody> {
  const result = await service.invoke(
    input.workspaceId ?? 'ws_a',
    input.workbench ?? 'ic',
    { target: input.target, input: input.body },
    input.cookie,
  )
  assert.equal(result.status, 200)
  return result.body as InvokeBody
}

function outputIds(result: { body: unknown }): string[] {
  return (result.body as { outputs: { outputId: string }[] }).outputs.map((entry) => entry.outputId)
}

test('服务注册示例扩展并按种类与输入输出发现和执行', async () => {
  const { service } = createExtensionServiceFixture([ownerScope])

  const filtered = await listExtensions(service, 'ws_a', 'ic', 'user-owner', {
    kind: 'node',
    inputType: 'video',
    outputType: 'image',
  })
  assert.equal(filtered.status, 'ok')
  assert.equal(filtered.workbench, 'ic')
  assert.equal(filtered.role, 'admin')
  assert.equal(filtered.canWrite, true)
  assert.deepEqual(
    filtered.extensions.map((extension) => extension.name),
    ['media.frame-extract'],
  )
  assert.ok(filtered.extensions.every((extension) => !('execute' in extension)))

  const result = await invokeExtension(service, {
    cookie: 'user-owner',
    target: { kind: 'exporter', name: 'exporter.mp4', version: '1.0.0' },
    body: { timelineId: 'tl-1', format: 'mp4' },
  })
  assert.equal(result.status, 'ok')
  assert.equal(result.extension.name, 'exporter.mp4')
  assert.equal(result.extension.version, '1.0.0')
  assert.deepEqual(result.output, { artifactId: 'artifact:tl-1:mp4', format: 'mp4' })
  assert.match(result.outputRef.outputId, /^out_/u)
})

test('三种工作台按授权发现与执行，越权工作台与只读角色被拒绝', async () => {
  const { service } = createExtensionServiceFixture([ownerScope, multiIcScope, multiCyScope, viewerScope])
  const icList = await listExtensions(service, 'ws_multi', 'ic', 'user-multi')
  const cyList = await listExtensions(service, 'ws_multi', 'cy', 'user-multi')
  assert.equal(icList.extensions.length, 4)
  assert.deepEqual(
    cyList.extensions.map((extension) => extension.name),
    ['media.frame-extract', 'effect.film-grain', 'exporter.mp4'],
  )
  await assert.rejects(
    invokeExtension(service, {
      workspaceId: 'ws_multi',
      workbench: 'cy',
      cookie: 'user-multi',
      target: { kind: 'provider', name: 'model.seedance', version: '1.0.0' },
      body: { prompt: '晨光', durationSec: 5 },
    }),
    (error: unknown) => {
      const failure = extensionError(error, 'EXTENSION_FORBIDDEN')
      assert.equal(failure.details.reason, 'workbench_not_allowed')
      return true
    },
  )
  const viewerList = await listExtensions(service, 'ws_view', 'ic', 'user-viewer')
  assert.equal(viewerList.canWrite, false)
  assert.deepEqual(viewerList.extensions, [])
  await assert.rejects(
    invokeExtension(service, {
      workspaceId: 'ws_view',
      cookie: 'user-viewer',
      target: { kind: 'effect', name: 'effect.film-grain', version: '1.0.0' },
      body: { videoVersionId: 'video-1', intensity: 0.5 },
    }),
    (error: unknown) => {
      const failure = extensionError(error, 'EXTENSION_FORBIDDEN')
      assert.equal(failure.details.reason, 'role_forbidden')
      return true
    },
  )
})

test('同一成员按各台开通记录分别取得管理员、普通和只读权限', async () => {
  const { service } = createExtensionServiceFixture([
    multiIcScope,
    { ...multiCyScope, role: 'member' },
    { ...multiIcScope, workbench: 'jm', ownerNamespace: 'ns_multi_jm', role: 'viewer' },
  ])
  const discover = (workbench: string) => listExtensions(service, 'ws_multi', workbench, 'user-multi')
  const ic = await discover('ic')
  const cy = await discover('cy')
  const jm = await discover('jm')
  assert.deepEqual([ic.role, cy.role, jm.role], ['admin', 'member', 'viewer'])
  assert.deepEqual([ic.canWrite, cy.canWrite, jm.canWrite], [true, true, false])
  assert.deepEqual(jm.extensions, [])
})

test('未开通工作台与跨工作台访问统一拒绝且不泄露内部字段', async () => {
  const { service } = createExtensionServiceFixture([ownerScope, multiIcScope, multiCyScope])
  await assert.rejects(
    listExtensions(service, 'ws_multi', 'jm', 'user-multi'),
    accessErrorWithCode('WORKBENCH_FORBIDDEN'),
  )
  await assert.rejects(listExtensions(service, 'ws_other', 'ic', 'user-missing'), (error: unknown) => {
    const failure = accessError(error, 'WORKBENCH_FORBIDDEN')
    assert.equal(failure.message, '无权访问该工作台')
    assert.ok(!failure.message.includes('ns_'))
    return true
  })
})

test('历史工程锁定版本在兼容与不兼容升级注册后保持不变，缺失不回退', async () => {
  const { service } = createExtensionServiceFixture([ownerScope])
  service.register([
    historyExporter({ version: '1.0.0', marker: 'v1' }),
    historyExporter({ version: '1.2.0', marker: 'v1.2' }),
  ])
  const target = { kind: 'exporter', name: 'exporter.history', version: '1.0.0' }
  const first = await invokeExtension(service, { cookie: 'user-owner', target, body: { timelineId: 'tl-1' } })
  assert.deepEqual(first.output, { artifactId: 'artifact:tl-1', version: 'v1' })

  service.register(historyExporter({ version: '2.0.0', marker: 'v2', breaking: true }))
  const compatible = await listExtensions(service, 'ws_a', 'ic', 'user-owner', {
    name: 'exporter.history',
    compatibleWith: '1.0.0',
  })
  assert.deepEqual(
    compatible.extensions.map((extension) => extension.version),
    ['1.2.0', '1.0.0'],
  )
  const stillOld = await invokeExtension(service, {
    cookie: 'user-owner',
    target,
    body: { timelineId: 'tl-1' },
  })
  assert.deepEqual(stillOld.output, { artifactId: 'artifact:tl-1', version: 'v1' })

  const upgraded = await service.upgradeLock(
    'ws_a',
    'ic',
    { lock: target, targetVersion: '1.2.0' },
    'user-owner',
  )
  assert.equal(upgraded.status, 200)
  assert.deepEqual((upgraded.body as { lock: unknown }).lock, { ...target, version: '1.2.0' })
  await assert.rejects(
    service.upgradeLock('ws_a', 'ic', { lock: target, targetVersion: '2.0.0' }, 'user-owner'),
    errorWithCode('EXTENSION_INCOMPATIBLE'),
  )
  const afterFailedUpgrade = await invokeExtension(service, {
    cookie: 'user-owner',
    target,
    body: { timelineId: 'tl-1' },
  })
  assert.deepEqual(afterFailedUpgrade.output, { artifactId: 'artifact:tl-1', version: 'v1' })
  assert.equal(outputIds(await service.listOutputs('ws_a', 'ic', 'user-owner')).length, 3)
})

test('缺失插件或锁定版本缺失时明确失败且不登记产物', async () => {
  const { service } = createExtensionServiceFixture([ownerScope])
  service.register([historyExporter({ version: '1.0.0', marker: 'v1' })])
  const target = { kind: 'exporter', name: 'exporter.history', version: '1.0.0' }
  await invokeExtension(service, {
    cookie: 'user-owner',
    target,
    body: { timelineId: 'tl-1' },
  })
  const outputsBefore = outputIds(await service.listOutputs('ws_a', 'ic', 'user-owner'))
  assert.equal(outputsBefore.length, 1)
  await assert.rejects(
    invokeExtension(service, {
      cookie: 'user-owner',
      target: { ...target, version: '1.3.0' },
      body: { timelineId: 'tl-1' },
    }),
    errorWithCode('EXTENSION_VERSION_NOT_FOUND'),
  )
  await assert.rejects(
    invokeExtension(service, {
      cookie: 'user-owner',
      target: { kind: 'exporter', name: 'exporter.missing', version: '1.0.0' },
      body: { timelineId: 'tl-1' },
    }),
    errorWithCode('EXTENSION_NOT_FOUND'),
  )
  assert.deepEqual(outputIds(await service.listOutputs('ws_a', 'ic', 'user-owner')), outputsBefore)
})

test('批量注册原子失败无残留，未授权权限的扩展不可发现也不可执行', async () => {
  const { service } = createExtensionServiceFixture([ownerScope])
  assert.throws(
    () => service.register([grayscaleEffect('1.0.0'), invalidGrayscaleEffect()]),
    errorWithCode('EXTENSION_DEFINITION_INVALID'),
  )
  const afterFailedBatch = await listExtensions(service, 'ws_a', 'ic', 'user-owner', {
    name: 'effect.grayscale',
  })
  assert.deepEqual(afterFailedBatch.extensions, [])

  service.register([grayscaleEffect('1.0.0'), permissionEffect('custom.restricted')])
  const restricted = await listExtensions(service, 'ws_a', 'ic', 'user-owner', {
    name: 'effect.restricted',
  })
  assert.deepEqual(restricted.extensions, [])
  await assert.rejects(
    invokeExtension(service, {
      cookie: 'user-owner',
      target: { kind: 'effect', name: 'effect.restricted', version: '1.0.0' },
      body: { sourceVersionId: 'video-1' },
    }),
    (error: unknown) => {
      const failure = extensionError(error, 'EXTENSION_FORBIDDEN')
      assert.equal(failure.details.reason, 'permission_missing')
      return true
    },
  )
})

test('输入输出不合规时不执行不登记，成功执行后才登记产物', async () => {
  const { service } = createExtensionServiceFixture([ownerScope])
  const calls = { count: 0 }
  const badCalls = { count: 0 }
  service.register([probeEffect(calls), invalidOutputEffect(badCalls)])
  await assert.rejects(
    invokeExtension(service, {
      cookie: 'user-owner',
      target: { kind: 'effect', name: 'effect.bad-output', version: '1.0.0' },
      body: { sourceVersionId: 'video-1' },
    }),
    errorWithCode('EXTENSION_OUTPUT_INVALID'),
  )
  assert.equal(badCalls.count, 1)
  assert.deepEqual(outputIds(await service.listOutputs('ws_a', 'ic', 'user-owner')), [])

  const probeTarget = { kind: 'effect', name: 'effect.probe', version: '1.0.0' }
  await assert.rejects(
    invokeExtension(service, {
      cookie: 'user-owner',
      target: probeTarget,
      body: { sourceVersionId: 42, strength: 0.5 },
    }),
    errorWithCode('EXTENSION_INPUT_INVALID'),
  )
  await assert.rejects(
    invokeExtension(service, {
      cookie: 'user-owner',
      target: probeTarget,
      body: { sourceVersionId: 'video-1', strength: 0.5, extra: true },
    }),
    errorWithCode('EXTENSION_INPUT_INVALID'),
  )
  await assert.rejects(
    service.invoke(
      'ws_a',
      'ic',
      {
        target: probeTarget,
        input: { sourceVersionId: 'video-1', strength: 0.5 },
        inputType: 'image',
      },
      'user-owner',
    ),
    errorWithCode('EXTENSION_IO_MISMATCH'),
  )
  assert.equal(calls.count, 0)
  assert.deepEqual(outputIds(await service.listOutputs('ws_a', 'ic', 'user-owner')), [])

  const success = await invokeExtension(service, {
    cookie: 'user-owner',
    target: probeTarget,
    body: { sourceVersionId: 'video-1', strength: 0.5 },
  })
  assert.deepEqual(success.output, { frameCount: 2 })
  assert.equal(calls.count, 1)
  assert.equal(outputIds(await service.listOutputs('ws_a', 'ic', 'user-owner')).length, 1)
})

test('执行上下文绑定当前工作台命名空间，登记产物按命名空间隔离', async () => {
  const { service, scopes } = createExtensionServiceFixture([multiIcScope, multiCyScope])
  service.register(namespaceEffect())
  const target = { kind: 'effect', name: 'effect.namespace', version: '1.0.0' }
  const ic = await service.invoke(
    'ws_multi',
    'ic',
    { target, input: { sourceVersionId: 'a' }, taskId: 'task-1', attemptId: 'attempt-1' },
    'user-multi',
  )
  const cy = await service.invoke('ws_multi', 'cy', { target, input: { sourceVersionId: 'b' } }, 'user-multi')
  const icOutput = (ic.body as { output: { namespace: string; taskId: string; attemptId: string } }).output
  const cyOutput = (cy.body as { output: { namespace: string; taskId: string; attemptId: string } }).output
  assert.equal(icOutput.namespace, 'ns_multi_ic')
  assert.equal(icOutput.taskId, 'task-1')
  assert.equal(icOutput.attemptId, 'attempt-1')
  assert.equal(cyOutput.namespace, 'ns_multi_cy')
  const icIds = outputIds(await service.listOutputs('ws_multi', 'ic', 'user-multi'))
  const cyIds = outputIds(await service.listOutputs('ws_multi', 'cy', 'user-multi'))
  assert.equal(icIds.length, 1)
  assert.equal(cyIds.length, 1)
  assert.notEqual(icIds[0], cyIds[0])

  scopes.splice(1, 1)
  await assert.rejects(
    service.discover('ws_multi', 'cy', {}, 'user-multi'),
    accessErrorWithCode('WORKBENCH_FORBIDDEN'),
  )
})
