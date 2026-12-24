import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createExtensionRegistry,
  defineExtension,
  exampleExtensions,
  EXTENSION_PERMISSIONS,
  object,
  string,
  ExtensionError,
} from '../src/index.mts'
import { caller, grainEffect } from './support/fixtures.mts'

test('注册示例节点、供应商、特效和导出器，可按种类与输入输出发现', () => {
  const registry = createExtensionRegistry(exampleExtensions)
  const all = registry.discover(caller())

  assert.deepEqual(all.map((extension) => extension.kind).sort(), ['effect', 'exporter', 'node', 'provider'])
  assert.deepEqual(
    registry.discover(caller(), { kind: 'node', inputType: 'video', outputType: 'image' }).map((x) => x.name),
    ['media.frame-extract'],
  )
  assert.deepEqual(
    registry
      .discover(caller(), { kind: 'exporter', inputType: 'timeline', outputType: 'video/mp4' })
      .map((x) => x.name),
    ['exporter.mp4'],
  )
  assert.deepEqual(registry.discover(caller(), { inputType: 'audio', outputType: 'video' }), [])
  assert.ok(all.every((extension) => extension.featureId.length > 0 && extension.permissions.length > 0))
})

test('注册拒绝无效定义，批量注册失败时不留下部分版本', () => {
  const registry = createExtensionRegistry()
  const grayscale = (version: string) =>
    defineExtension({
      kind: 'effect',
      name: 'effect.grayscale',
      version,
      featureId: 'MP-003',
      title: '灰度',
      workbenches: ['ic'],
      permissions: [EXTENSION_PERMISSIONS.mediaRead],
      resourceClass: 'render',
      input: { types: ['video'], schema: object({ videoVersionId: string() }) },
      output: { types: ['video'], schema: object({ videoVersionId: string() }) },
      execute: (input) => ({ videoVersionId: input.videoVersionId }),
    })
  const valid = grayscale('1.0.0')

  assert.throws(
    () => registry.register([valid, grayscale('2')]),
    (error: unknown) => error instanceof ExtensionError && error.code === 'EXTENSION_DEFINITION_INVALID',
  )
  assert.deepEqual(registry.discover(caller()), [])

  registry.register(valid)
  assert.throws(
    () => registry.register(valid),
    (error: unknown) => error instanceof ExtensionError && error.code === 'EXTENSION_ALREADY_REGISTERED',
  )
})

test('同名不同版本按输入输出与兼容线筛选，不跨主版本', () => {
  const registry = createExtensionRegistry([
    grainEffect({ version: '1.0.0', marker: 'v1' }),
    grainEffect({ version: '1.2.0', marker: 'v12' }),
    grainEffect({ version: '2.0.0', marker: 'v2', inputTypes: ['image'] }),
  ])

  assert.deepEqual(
    registry.discover(caller(), { name: 'effect.film-grain' }).map((extension) => extension.version),
    ['2.0.0', '1.2.0', '1.0.0'],
  )
  assert.deepEqual(
    registry.discover(caller(), { name: 'effect.film-grain', version: '1.2.0' }).map((x) => x.version),
    ['1.2.0'],
  )
  assert.deepEqual(
    registry.discover(caller(), { compatibleWith: '1.0.0' }).map((extension) => extension.version),
    ['1.2.0', '1.0.0'],
  )
  assert.deepEqual(
    registry
      .discover(caller(), { name: 'effect.film-grain', inputType: 'video' })
      .map((extension) => extension.version),
    ['1.2.0', '1.0.0'],
  )

  registry.register(grainEffect({ kind: 'node', version: '1.0.0', marker: 'node' }))
  assert.deepEqual(
    registry.discover(caller(), { name: 'effect.film-grain' }).map((extension) => extension.kind),
    ['node', 'effect', 'effect', 'effect'],
  )
  assert.deepEqual(
    registry.discover(caller(), { name: 'effect.film-grain', kind: 'node' }).map((x) => x.kind),
    ['node'],
  )
})
