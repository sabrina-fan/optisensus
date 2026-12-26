import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jmFailureStatus } from '../src/jm/errors.ts'
import { normalizeModelParameters } from '../src/jm/model-params.ts'
import {
  parseCreateTaskBody,
  parseGenerateTaskBody,
  parseUpdateTaskBody,
  storedModelParameters,
} from '../src/jm/task-policy.ts'
import type { ModelParameterFieldView } from '../src/mp-005-views.ts'
import type { JmJsonObject } from '../src/jm/types.ts'

const fields: Record<string, ModelParameterFieldView> = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 20 },
  duration: { type: 'integer', required: false, min: 5, max: 30, default: 10 },
  ratio: { type: 'enum', required: false, enum: ['720p', '480p'], default: '720p' },
  seed: { type: 'number', required: false, min: 0, max: 1 },
  muted: { type: 'boolean', required: false, default: false },
}

function assertParseFailure(
  parsed: { ok: boolean; tampered?: boolean; code?: string },
  expected: { tampered?: boolean; code?: string } = {},
): void {
  assert.equal(parsed.ok, false)
  assert.equal(parsed.tampered, expected.tampered ?? false)
  if (expected.code !== undefined) assert.equal(parsed.code, expected.code)
}

function taskBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: '口播任务',
    kind: 'narration',
    script: '合成文案',
    scene: '合成场景',
    speed: 4.2,
    budget: 300,
    modelProfileKey: 'video-primary',
    modelParameters: { prompt: '开场口播', duration: 12 },
    ...overrides,
  }
}

test('口播任务创建解析场景与模型参数，缺省保留空值', () => {
  const parsed = parseCreateTaskBody(taskBody())
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.value.scene, '合成场景')
  assert.equal(parsed.value.modelProfileKey, 'video-primary')
  assert.deepEqual(parsed.value.modelParameters, { prompt: '开场口播', duration: 12 })

  const defaults = parseCreateTaskBody({
    ...taskBody(),
    scene: undefined,
    modelProfileKey: undefined,
    modelParameters: undefined,
  })
  assert.equal(defaults.ok, true)
  if (!defaults.ok) return
  assert.equal(defaults.value.scene, '')
  assert.equal(defaults.value.modelProfileKey, null)
  assert.deepEqual(defaults.value.modelParameters, {})
})

test('口播任务创建拒绝非法场景、模型键与参数，身份字段篡改单独标记', () => {
  assertParseFailure(parseCreateTaskBody(taskBody({ scene: 'x'.repeat(20_001) })))
  assertParseFailure(parseCreateTaskBody(taskBody({ scene: 12 })))
  assertParseFailure(parseCreateTaskBody(taskBody({ modelProfileKey: 'bad/key' })))
  assertParseFailure(parseCreateTaskBody(taskBody({ modelProfileKey: 42 })))
  assertParseFailure(parseCreateTaskBody(taskBody({ modelParameters: [] })))
  assertParseFailure(parseCreateTaskBody(taskBody({ modelParameters: { prompt: Number.NaN } })))
  assertParseFailure(
    parseCreateTaskBody(taskBody({ modelProfileKey: null, modelParameters: { prompt: 'x' } })),
    {
      code: 'JM_MODEL_PARAMETERS_INVALID',
    },
  )
  assertParseFailure(parseCreateTaskBody(taskBody({ modelParameters: { prompt: 'x'.repeat(40_000) } })))
  assertParseFailure(parseCreateTaskBody(taskBody({ workspaceId: 'ws-forged' })), { tampered: true })
})

for (const action of ['创建', '编辑']) {
  test(`口播任务${action}只接受正安全整数微元，语速仍可为小数`, () => {
    const parse = (budget: unknown) => {
      const fields = { name: '口播', script: '早上好。', speed: 4.2, budget }
      return action === '创建'
        ? parseCreateTaskBody({ ...fields, kind: 'narration' })
        : parseUpdateTaskBody({ ...fields, expectedVersion: 3 })
    }
    for (const amount of [1, Number.MAX_SAFE_INTEGER]) {
      const parsed = parse(amount)
      assert.ok(parsed.ok)
      assert.equal(parsed.value.budget, amount)
      assert.equal(parsed.value.speed, 4.2)
    }
    for (const amount of [
      0,
      -1,
      0.5,
      1.5,
      Number.MAX_SAFE_INTEGER + 1,
      Infinity,
      NaN,
      '1',
      null,
      undefined,
    ]) {
      assert.equal(parse(amount).ok, false, String(amount))
    }
  })
}

test('口播任务更新与生成请求校验版本和可选的模型选择', () => {
  const update = {
    name: '更新任务',
    script: '新文案',
    scene: '新场景',
    speed: 5,
    budget: 600,
    expectedVersion: 3,
    modelProfileKey: 'video-backup',
    modelParameters: { quality: 'high' },
  }
  const parsed = parseUpdateTaskBody(update)
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    assert.equal(parsed.value.expectedVersion, 3)
    assert.equal(parsed.value.modelProfileKey, 'video-backup')
    assert.deepEqual(parsed.value.modelParameters, { quality: 'high' })
  }

  const preserved = parseUpdateTaskBody({
    name: '只改文案',
    script: '文案',
    speed: 4,
    budget: 100,
    expectedVersion: 1,
  })
  assert.equal(preserved.ok, true)
  if (preserved.ok) {
    assert.equal(preserved.value.modelProfileKey, undefined)
    assert.equal(preserved.value.modelParameters, undefined)
  }

  const cleared = parseUpdateTaskBody({ ...update, modelProfileKey: null, modelParameters: {} })
  assert.equal(cleared.ok && cleared.value.modelProfileKey, null)
  assert.deepEqual(cleared.ok && cleared.value.modelParameters, {})

  for (const invalid of [
    { ...update, expectedVersion: 0 },
    { ...update, expectedVersion: 1.5 },
    { ...update, expectedVersion: undefined },
    { ...update, scene: 'x'.repeat(20_001) },
    { ...update, modelProfileKey: 'bad key' },
    { ...update, modelProfileKey: null, modelParameters: { prompt: 'x' } },
  ]) {
    assert.equal(parseUpdateTaskBody(invalid).ok, false)
  }
  assertParseFailure(parseUpdateTaskBody({ ...update, ownerNamespace: 'ns' }), { tampered: true })

  assert.deepEqual(parseGenerateTaskBody({ expectedVersion: 2 }), { ok: true, value: { expectedVersion: 2 } })
  for (const invalid of [
    {},
    { expectedVersion: 0 },
    { expectedVersion: '2' },
    { expectedVersion: 2, modelProfileKey: 'x' },
  ]) {
    assert.equal(parseGenerateTaskBody(invalid).ok, false)
  }
  assertParseFailure(parseGenerateTaskBody({ expectedVersion: 2, userId: 'u' }), { tampered: true })
})

test('模型参数按平台定义归一化默认值并拒绝越界与未知字段', () => {
  const normalized = normalizeModelParameters(fields, { prompt: '你好', seed: 0.5 })
  assert.equal(normalized.ok, true)
  if (normalized.ok) {
    assert.deepEqual(normalized.value, {
      prompt: '你好',
      duration: 10,
      ratio: '720p',
      seed: 0.5,
      muted: false,
    })
  }
  const withMuted = normalizeModelParameters(fields, { prompt: '你好', muted: true })
  assert.equal(withMuted.ok && withMuted.value.muted, true)

  const failures: [JmJsonObject, string][] = [
    [{ prompt: '你好', extra: 1 }, '不在模型定义内'],
    [{}, '请填写参数 prompt'],
    [{ prompt: 12 }, '必须为文本'],
    [{ prompt: '' }, '长度不能少于 1'],
    [{ prompt: 'x'.repeat(21) }, '长度不能超过 20'],
    [{ prompt: '你好', duration: 5.5 }, '必须为整数'],
    [{ prompt: '你好', duration: 4 }, '不能小于 5'],
    [{ prompt: '你好', duration: 31 }, '不能大于 30'],
    [{ prompt: '你好', ratio: '1080p' }, '不在允许的选项内'],
    [{ prompt: '你好', seed: '0.5' }, '必须为数字'],
    [{ prompt: '你好', seed: Number.NaN }, '必须为数字'],
    [{ prompt: '你好', seed: 2 }, '不能大于 1'],
    [{ prompt: '你好', muted: 'yes' }, '必须为布尔值'],
  ]
  for (const [raw, message] of failures) {
    const result = normalizeModelParameters(fields, raw)
    assert.equal(result.ok, false, JSON.stringify(raw))
    if (!result.ok) assert.ok(result.message.includes(message), `${result.message} 应包含 ${message}`)
  }
  assert.deepEqual(storedModelParameters({ prompt: 'x' }), { prompt: 'x' })
  assert.throws(() => storedModelParameters([]), /模型参数损坏/)
  assert.throws(() => storedModelParameters({ prompt: Number.NaN }), /模型参数损坏/)
})

test('JM 模型与素材生成前检查错误码有稳定状态', () => {
  assert.equal(jmFailureStatus('JM_MODEL_REQUIRED'), 409)
  assert.equal(jmFailureStatus('JM_MODEL_NOT_FOUND'), 404)
  assert.equal(jmFailureStatus('JM_MODEL_UNAVAILABLE'), 409)
  assert.equal(jmFailureStatus('JM_MODEL_DISABLED'), 403)
  assert.equal(jmFailureStatus('JM_AUTHORIZATION_REVOKED'), 403)
  assert.equal(jmFailureStatus('JM_MODEL_CONFIG_CHANGED'), 409)
  assert.equal(jmFailureStatus('JM_MODEL_PARAMETERS_INVALID'), 400)
  assert.equal(jmFailureStatus('JM_MATERIAL_REQUIRED'), 409)
  assert.equal(jmFailureStatus('JM_MATERIAL_UNAVAILABLE'), 409)
  assert.equal(jmFailureStatus('JM_SCRIPT_REQUIRED'), 409)
})
