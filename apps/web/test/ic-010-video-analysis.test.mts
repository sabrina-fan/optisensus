import assert from 'node:assert/strict'
import test from 'node:test'
import { mediaGrant, mediaTool } from '../app/ic-010/assistant-lab/media-tools.ts'
test('视频问答进入媒体审批并单独选择视觉模型', () => {
  assert.equal(mediaGrant(['analyze_video']), true)
  assert.equal(mediaTool('analyze_video')?.purpose, 'text.generate')
})

import { buildModelParameters } from '../app/ic-010/assistant-lab/assistant-types.ts'

test('IC-010 不将枚举首项、数字下限或问题正文猜作必填参数', () => {
  const params = {
    reasoning_effort: { type: 'enum', enum: ['low', 'high'], required: true },
    max_tokens: { type: 'integer', min: 1, required: true },
  } as const
  const profile = {
    modelId: 'model',
    parameters: { ...params, reasoning_effort: { ...params.reasoning_effort, enum: ['low', 'high'] } },
  }
  assert.throws(() => buildModelParameters(profile, '问题', 'on'), /max_tokens/u)
  assert.throws(
    () =>
      buildModelParameters({ ...profile, parameters: { other: { type: 'string', required: true } } }, '问题'),
    /other/u,
  )
  const configured = {
    ...profile,
    parameters: { ...profile.parameters, max_tokens: { ...params.max_tokens, default: 8192 } },
  }
  assert.deepEqual(buildModelParameters(configured, '问题', 'on'), {
    reasoning_effort: 'high',
    max_tokens: 8192,
  })
  assert.throws(() => buildModelParameters(configured, '问题', 'off'), /reasoning_effort/u)
})

test('IC-010 推理仅映射到已发布的标量，档案值与明确开关互不覆盖', () => {
  const enumeration = (values: string[]) => ({ type: 'enum' as const, required: false, enum: values })
  const deep = { modelId: 'deepseek-chat', parameters: { thinking: enumeration(['enabled', 'disabled']) } }
  assert.deepEqual(buildModelParameters(deep, '问题', 'off'), { thinking: 'disabled' })
  assert.deepEqual(buildModelParameters({ ...deep, modelId: 'mimo' }, '问题', 'on'), { thinking: 'enabled' })
  const gemini = {
    modelId: 'gemini-2.5-pro',
    parameters: { thinkingBudget: { type: 'integer' as const, required: false, min: -1 } },
  }
  assert.deepEqual(buildModelParameters(gemini, '问题', 'on'), { thinkingBudget: -1 })
  assert.deepEqual(
    buildModelParameters(
      { modelId: 'gemini-3', parameters: { thinkingLevel: enumeration(['low', 'high']) } },
      '问题',
      'on',
    ),
    { thinkingLevel: 'high' },
  )
  const effort = {
    modelId: 'chat',
    parameters: { reasoning_effort: { ...enumeration(['low', 'high', 'none']), default: 'low' } },
  }
  assert.deepEqual(buildModelParameters(effort, '问题'), { reasoning_effort: 'low' })
  assert.deepEqual(buildModelParameters(effort, '问题', 'off'), { reasoning_effort: 'none' })
  assert.throws(() => buildModelParameters({ ...effort, parameters: {} }, '问题', 'on'), /推理/u)
})

test('IC-010 可选推理省略与不兼容预算、歧义档案', () => {
  const parameters = { reasoning_effort: { type: 'enum' as const, required: false, enum: ['low', 'high'] } }
  assert.deepEqual(buildModelParameters({ modelId: 'chat', parameters }, '问题', 'off'), {})
  const thinkingBudget = { type: 'integer' as const, required: false }
  assert.throws(
    () => buildModelParameters({ modelId: 'other-2.5', parameters: { thinkingBudget } }, '问题', 'on'),
    /thinkingBudget/u,
  )
  assert.throws(
    () =>
      buildModelParameters(
        { modelId: 'gemini-2.5', parameters: { ...parameters, thinkingBudget } },
        '问题',
        'on',
      ),
    /推理/u,
  )
})
