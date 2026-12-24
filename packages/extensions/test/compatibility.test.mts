import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createExtensionRegistry,
  defineExtension,
  EXTENSION_PERMISSIONS,
  ExtensionError,
  isCompatibleUpgrade,
  object,
  string,
  type ExtensionDefinition,
  type ExtensionLock,
} from '../src/index.mts'
import { caller, rejectsWithCode, testContext } from './support/fixtures.mts'

function mp4Exporter(options: {
  readonly version: string
  readonly marker: string
  readonly breaking?: boolean
}): ExtensionDefinition {
  const input = options.breaking
    ? object({
        timelineId: string({ minLength: 1 }),
        projectId: string({ minLength: 1 }),
      })
    : object({ timelineId: string({ minLength: 1 }) })
  return defineExtension({
    kind: 'exporter',
    name: 'exporter.mp4',
    version: options.version,
    featureId: 'SH-007',
    title: 'MP4 成片导出',
    workbenches: ['ic', 'cy', 'jm'],
    permissions: [EXTENSION_PERMISSIONS.exportDeliver, EXTENSION_PERMISSIONS.mediaRead],
    resourceClass: 'render',
    input: { types: ['timeline'], schema: input },
    output: {
      types: ['video/mp4'],
      schema: object({
        artifactId: string({ minLength: 1 }),
        version: string({ minLength: 1 }),
      }),
    },
    execute: (value) => ({
      artifactId: `artifact:${value.timelineId}`,
      version: options.marker,
    }),
  })
}

test('历史工程锁定版本在兼容与不兼容升级注册后仍按原版本执行', async () => {
  const registry = createExtensionRegistry([
    mp4Exporter({ version: '1.0.0', marker: 'v1' }),
    mp4Exporter({ version: '1.2.0', marker: 'v1.2' }),
  ])
  const projectLock = { kind: 'exporter', name: 'exporter.mp4', version: '1.0.0' } as const
  const { context } = testContext()
  const invokeLock = (target: ExtensionLock, input: unknown) =>
    registry.invoke({ target, caller: caller(), input, context })

  assert.deepEqual((await invokeLock(projectLock, { timelineId: 'tl-1' })).output, {
    artifactId: 'artifact:tl-1',
    version: 'v1',
  })

  registry.register(mp4Exporter({ version: '2.0.0', marker: 'v2', breaking: true }))
  assert.deepEqual(
    registry
      .discover(caller(), { name: 'exporter.mp4', compatibleWith: '1.0.0' })
      .map((extension) => extension.version),
    ['1.2.0', '1.0.0'],
  )
  assert.deepEqual((await invokeLock(projectLock, { timelineId: 'tl-1' })).output, {
    artifactId: 'artifact:tl-1',
    version: 'v1',
  })

  const upgraded = registry.upgradeLock(projectLock, '1.2.0')
  assert.deepEqual(upgraded, { kind: 'exporter', name: 'exporter.mp4', version: '1.2.0' })
  assert.deepEqual((await invokeLock(upgraded, { timelineId: 'tl-1' })).output, {
    artifactId: 'artifact:tl-1',
    version: 'v1.2',
  })

  assert.throws(
    () => registry.upgradeLock(projectLock, '2.0.0'),
    (error: unknown) => error instanceof ExtensionError && error.code === 'EXTENSION_INCOMPATIBLE',
  )
  assert.deepEqual((await invokeLock(projectLock, { timelineId: 'tl-1' })).output, {
    artifactId: 'artifact:tl-1',
    version: 'v1',
  })
  await rejectsWithCode(
    registry.invoke({
      target: { kind: 'exporter', name: 'exporter.mp4', version: '2.0.0' },
      caller: caller(),
      input: { timelineId: 'tl-1' },
      context,
    }),
    'EXTENSION_INPUT_INVALID',
  )
})

test('缺失插件或锁定版本缺失时明确失败，不回退到不兼容版本', async () => {
  const registry = createExtensionRegistry([mp4Exporter({ version: '2.0.0', marker: 'v2', breaking: true })])
  const { context, probe } = testContext()
  const oldLock = { kind: 'exporter', name: 'exporter.mp4', version: '1.0.0' } as const

  const missingVersion = await rejectsWithCode(
    registry.invoke({
      target: oldLock,
      caller: caller(),
      input: { timelineId: 'tl-1', projectId: 'prj-1' },
      context,
    }),
    'EXTENSION_VERSION_NOT_FOUND',
  )
  assert.deepEqual(missingVersion.details.available, ['2.0.0'])

  await rejectsWithCode(
    registry.invoke({
      target: { kind: 'exporter', name: 'exporter.missing', version: '1.0.0' },
      caller: caller(),
      input: { timelineId: 'tl-1' },
      context,
    }),
    'EXTENSION_NOT_FOUND',
  )
  assert.deepEqual(probe.registered, [])

  assert.throws(
    () => registry.upgradeLock(oldLock, '1.3.0'),
    (error: unknown) => error instanceof ExtensionError && error.code === 'EXTENSION_VERSION_NOT_FOUND',
  )
  assert.deepEqual(oldLock, { kind: 'exporter', name: 'exporter.mp4', version: '1.0.0' })

  const baseRegistry = createExtensionRegistry([mp4Exporter({ version: '1.0.0', marker: 'v1' })])
  assert.throws(
    () => baseRegistry.upgradeLock(oldLock, '1.3.0'),
    (error: unknown) => error instanceof ExtensionError && error.code === 'EXTENSION_VERSION_NOT_FOUND',
  )
  assert.throws(
    () => baseRegistry.upgradeLock(oldLock, '2'),
    (error: unknown) => error instanceof ExtensionError && error.code === 'EXTENSION_VERSION_INVALID',
  )
})

test('兼容升级按主版本判定，0.x 按次版本判定', () => {
  assert.equal(isCompatibleUpgrade('1.0.0', '1.0.0'), true)
  assert.equal(isCompatibleUpgrade('1.0.0', '1.4.2'), true)
  assert.equal(isCompatibleUpgrade('1.2.0', '1.0.0'), false)
  assert.equal(isCompatibleUpgrade('1.0.0', '2.0.0'), false)
  assert.equal(isCompatibleUpgrade('0.2.1', '0.2.4'), true)
  assert.equal(isCompatibleUpgrade('0.2.1', '0.3.0'), false)
  assert.equal(isCompatibleUpgrade('bad', '1.0.0'), false)
})
