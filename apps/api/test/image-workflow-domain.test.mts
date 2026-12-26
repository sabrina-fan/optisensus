import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseImageWorkflowConfig } from '../src/image-workflows/config.ts'
import {
  ImageWorkflowError,
  deriveImageWorkflowProgress,
  deriveImageWorkflowStatus,
  parseImageWorkflowTemplate,
  renderImageWorkflowItem,
} from '../src/image-workflows/domain.ts'

const templateSnapshot = {
  schema: 'optisensus.image-workflow/v1',
  variables: [
    { key: 'subject', label: '主题', required: true },
    { key: 'style', label: '风格', required: false, defaultValue: '水彩' },
  ],
  promptTemplate: '{{style}}风格的{{subject}}',
}

function invalidCode(action: () => unknown): string {
  try {
    action()
  } catch (error) {
    assert.ok(error instanceof ImageWorkflowError)
    return error.code
  }
  assert.fail('预期抛出 ImageWorkflowError')
}

test('IC-006 图片工作流模板解析拒绝未知字段、重复变量与未声明占位符', () => {
  const template = parseImageWorkflowTemplate(templateSnapshot)
  assert.deepEqual(
    template.variables.map((item) => item.key),
    ['subject', 'style'],
  )
  assert.equal(
    invalidCode(() => parseImageWorkflowTemplate({ ...templateSnapshot, schema: 'other/v1' })),
    'IMAGE_WORKFLOW_TEMPLATE_INVALID',
  )
  assert.equal(
    invalidCode(() =>
      parseImageWorkflowTemplate({
        ...templateSnapshot,
        variables: [
          { key: 'subject', required: true },
          { key: 'subject', required: false },
        ],
      }),
    ),
    'IMAGE_WORKFLOW_TEMPLATE_INVALID',
  )
  assert.equal(
    invalidCode(() =>
      parseImageWorkflowTemplate({ ...templateSnapshot, promptTemplate: '未声明 {{missing}}' }),
    ),
    'IMAGE_WORKFLOW_TEMPLATE_INVALID',
  )
})

test('IC-006 图片工作流配置节点解析拒绝未知字段、非法键与不匹配类型', () => {
  const config = parseImageWorkflowConfig({
    profileKey: 'image-default',
    aspectRatio: '16:9',
    count: 1,
    parameters: { prompt: '{{subject}} / {{style}}' },
    references: [],
  })
  assert.equal(config.profileKey, 'image-default')
  assert.equal(config.kind, 'image')
  assert.deepEqual(config.parameters, { prompt: '{{subject}} / {{style}}' })
  assert.equal(
    invalidCode(() => parseImageWorkflowConfig({ profileKey: 'image-default', provider: 'vendor' })),
    'IMAGE_WORKFLOW_CONFIG_INVALID',
  )
  assert.equal(
    invalidCode(() => parseImageWorkflowConfig({ profileKey: 'bad key' })),
    'IMAGE_WORKFLOW_CONFIG_INVALID',
  )
  assert.equal(
    invalidCode(() => parseImageWorkflowConfig({ profileKey: 'image-default', count: 11 })),
    'IMAGE_WORKFLOW_CONFIG_INVALID',
  )
  assert.equal(
    invalidCode(() => parseImageWorkflowConfig({ profileKey: 'image-default', kind: 'workflow' })),
    'IMAGE_WORKFLOW_CONFIG_INVALID',
  )
  const workflowConfig = parseImageWorkflowConfig({
    profileKey: 'workflow-default',
    kind: 'workflow',
    workflow: { key: 'upscale', version: 'v1' },
  })
  assert.deepEqual(workflowConfig.workflow, { key: 'upscale', version: 'v1' })
})

test('IC-006 变量渲染与至少两项进度状态推导', () => {
  const template = parseImageWorkflowTemplate(templateSnapshot)
  const config = parseImageWorkflowConfig({
    profileKey: 'image-default',
    parameters: { prompt: '{{style}}-{{subject}}', nested: ['{{subject}}', 7] },
  })
  const rendered = renderImageWorkflowItem(template, config, { subject: '湖面' })
  assert.deepEqual(rendered.variables, { subject: '湖面', style: '水彩' })
  assert.equal(rendered.prompt, '水彩风格的湖面')
  assert.deepEqual(rendered.parameters, { prompt: '水彩-湖面', nested: ['湖面', 7] })
  assert.equal(
    invalidCode(() => renderImageWorkflowItem(template, config, {})),
    'IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID',
  )
  assert.equal(
    invalidCode(() => renderImageWorkflowItem(template, config, { subject: '湖面', extra: 'x' })),
    'IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID',
  )

  const progress = (statuses: string[]) => deriveImageWorkflowProgress(statuses.map((status) => ({ status })))
  assert.deepEqual(progress(['succeeded', 'pending']), {
    total: 2,
    pending: 1,
    running: 0,
    succeeded: 1,
    failed: 0,
    cancelled: 0,
  })
  assert.equal(deriveImageWorkflowStatus(progress(['succeeded', 'pending'])), 'pending')
  assert.equal(deriveImageWorkflowStatus(progress(['succeeded', 'running'])), 'running')
  assert.equal(deriveImageWorkflowStatus(progress(['succeeded', 'succeeded'])), 'succeeded')
  assert.equal(deriveImageWorkflowStatus(progress(['succeeded', 'cancelled'])), 'partial')
  assert.equal(deriveImageWorkflowStatus(progress(['cancelled', 'cancelled'])), 'cancelled')
  assert.equal(deriveImageWorkflowStatus(progress(['failed', 'cancelled'])), 'failed')
})

test('IC-006 批量参数缺省或留空 prompt 时分别传入本项提示词', () => {
  const template = parseImageWorkflowTemplate(templateSnapshot)
  for (const parameters of [{ seed: 1 }, { seed: 1, prompt: '  ' }]) {
    const config = parseImageWorkflowConfig({ profileKey: 'image-default', parameters })
    const first = renderImageWorkflowItem(template, config, { subject: '湖面' })
    const second = renderImageWorkflowItem(template, config, { subject: '山峦', style: '油画' })
    assert.deepEqual(first.parameters, { seed: 1, prompt: '水彩风格的湖面' })
    assert.deepEqual(second.parameters, { seed: 1, prompt: '油画风格的山峦' })
  }
})

test('IC-006 拒绝嵌套配置中的未声明占位符', () => {
  const template = parseImageWorkflowTemplate(templateSnapshot)
  const config = parseImageWorkflowConfig({
    profileKey: 'image-default',
    parameters: { tags: ['保留{{subject}}', '去掉{{watermark}}'] },
  })
  assert.equal(
    invalidCode(() => renderImageWorkflowItem(template, config, { subject: '湖面' })),
    'IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID',
  )
})
