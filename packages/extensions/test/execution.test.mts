import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createExtensionRegistry,
  defineExtension,
  EXTENSION_PERMISSIONS,
  number,
  object,
  string,
  type ExtensionDefinition,
} from '../src/index.mts'
import { caller, grainEffect, rejectsWithCode, testContext } from './support/fixtures.mts'

const effectTarget = { kind: 'effect', name: 'effect.probe', version: '1.0.0' } as const

function probeEffect(
  execute: (input: { sourceVersionId: string; strength: number }) => { frameCount: number },
): ExtensionDefinition {
  return defineExtension({
    kind: 'effect',
    name: 'effect.probe',
    version: '1.0.0',
    featureId: 'MP-003',
    title: '测试特效',
    workbenches: ['ic'],
    permissions: [EXTENSION_PERMISSIONS.mediaRead, EXTENSION_PERMISSIONS.mediaWrite],
    resourceClass: 'render',
    input: {
      types: ['video'],
      schema: object({
        sourceVersionId: string({ minLength: 1 }),
        strength: number({ minimum: 0, maximum: 1 }),
      }),
    },
    output: {
      types: ['video'],
      schema: object({ frameCount: number({ integer: true }) }),
    },
    execute,
  })
}

test('执行前校验输入，输出校验通过后才登记产物', async () => {
  const registry = createExtensionRegistry([grainEffect({ version: '1.0.0', marker: 'v1' })])
  const { context, probe } = testContext()
  const result = await registry.invoke({
    target: { kind: 'effect', name: 'effect.film-grain', version: '1.0.0' },
    caller: caller(),
    input: { videoVersionId: 'video-1' },
    context,
    inputType: 'video',
    outputType: 'video',
  })

  assert.equal(result.extension.kind, 'effect')
  assert.equal(result.extension.version, '1.0.0')
  assert.deepEqual(result.output, { marker: 'v1:video-1' })
  assert.deepEqual(probe.registered, [{ marker: 'v1:video-1' }])
  assert.equal(result.outputRef.outputId, 'out-1')
})

test('输入不符合模式或端口类型不匹配时拒绝执行', async () => {
  let calls = 0
  const registry = createExtensionRegistry([
    probeEffect((input) => {
      calls += 1
      return { frameCount: input.strength > 0 ? 2 : 0 }
    }),
  ])
  const { context, probe } = testContext()
  const base = { target: effectTarget, caller: caller(), context }

  const invalidInput = await rejectsWithCode(
    registry.invoke({
      ...base,
      input: { sourceVersionId: 42, strength: 0.5 },
    }),
    'EXTENSION_INPUT_INVALID',
  )
  const issues = invalidInput.details.issues as readonly { path: string }[]
  assert.ok(issues.some((issue) => issue.path === '$.sourceVersionId'))

  await rejectsWithCode(
    registry.invoke({
      ...base,
      input: { sourceVersionId: 'video-1', strength: 0.5, extra: true },
    }),
    'EXTENSION_INPUT_INVALID',
  )
  await rejectsWithCode(
    registry.invoke({
      ...base,
      input: { sourceVersionId: 'video-1', strength: 0.5 },
      inputType: 'image',
    }),
    'EXTENSION_IO_MISMATCH',
  )
  await rejectsWithCode(
    registry.invoke({
      ...base,
      input: { sourceVersionId: 'video-1', strength: 0.5 },
      outputType: 'audio',
    }),
    'EXTENSION_IO_MISMATCH',
  )
  assert.equal(calls, 0)
  assert.deepEqual(probe.registered, [])
})

test('扩展返回不符合输出模式时拒绝并禁止登记产物', async () => {
  let calls = 0
  const registry = createExtensionRegistry([
    probeEffect(() => {
      calls += 1
      return { frameCount: Number.NaN }
    }),
  ])
  const { context, probe } = testContext()
  const error = await rejectsWithCode(
    registry.invoke({
      target: effectTarget,
      caller: caller(),
      input: { sourceVersionId: 'video-1', strength: 0.5 },
      context,
    }),
    'EXTENSION_OUTPUT_INVALID',
  )

  assert.equal(calls, 1)
  assert.deepEqual(probe.registered, [])
  assert.ok(Array.isArray(error.details.issues))
})

test('输入输出对象含原型链同名字段时仍按额外字段拒绝', async () => {
  let calls = 0
  const registry = createExtensionRegistry([
    probeEffect((input) => {
      calls += 1
      return { frameCount: input.strength > 0 ? 2 : 0 }
    }),
  ])
  const { context, probe } = testContext()
  const base = { target: effectTarget, caller: caller(), context }

  await rejectsWithCode(
    registry.invoke({
      ...base,
      input: { sourceVersionId: 'video-1', strength: 0.5, toString: 'x' },
    }),
    'EXTENSION_INPUT_INVALID',
  )
  assert.equal(calls, 0)
  assert.deepEqual(probe.registered, [])
})

test('输出对象含原型链同名字段时拒绝并禁止登记产物', async () => {
  let calls = 0
  const registry = createExtensionRegistry([
    probeEffect(() => {
      calls += 1
      return { frameCount: 2, toString: 'x' } as unknown as { frameCount: number }
    }),
  ])
  const { context, probe } = testContext()

  await rejectsWithCode(
    registry.invoke({
      target: effectTarget,
      caller: caller(),
      input: { sourceVersionId: 'video-1', strength: 0.5 },
      context,
    }),
    'EXTENSION_OUTPUT_INVALID',
  )
  assert.equal(calls, 1)
  assert.deepEqual(probe.registered, [])
})
