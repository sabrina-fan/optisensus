import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseImageWorkflowConfig } from '../src/image-workflows/config.ts'
import { parseImageWorkflowTemplate, renderImageWorkflowItem } from '../src/image-workflows/domain.ts'

// InfiniteCanvas creative-workflow-workspace.tsx 1864–1883, image.ts 539–545
test('IC-006 普通模板保留变量原值，图片请求追加字面负词并前置系统词', () => {
  const template = parseImageWorkflowTemplate({
    schema: 'optisensus.image-workflow/v1',
    variables: [
      { key: 'scene.name', type: 'textarea' },
      { key: 'back-lit', type: 'boolean' },
      { key: 'edge', type: 'boolean', defaultValue: 'true' },
    ],
    promptTemplate: '  {{ scene.name }}\n逆光 {{back-lit}}，边缘 {{ edge }}  ',
    negativePrompt: '  水印、{{edge}}  ',
    systemPrompt: '  原图\n保真  ',
  })
  const item = renderImageWorkflowItem(template, parseImageWorkflowConfig({ profileKey: 'image-default' }), {
    'scene.name': '  海岸 $&\n  灯塔 ',
  })
  assert.deepEqual(item.variables, { 'scene.name': '  海岸 $&\n  灯塔 ', 'back-lit': 'false', edge: 'true' })
  assert.equal(item.prompt, '海岸 $&\n  灯塔 \n逆光 关闭，边缘 开启\n\n避免：水印、{{edge}}')
  assert.deepEqual(item.parameters, {
    prompt: '原图\n保真\n\n海岸 $&\n  灯塔 \n逆光 关闭，边缘 开启\n\n避免：水印、{{edge}}',
  })
})

test('IC-006 必填默认值空白时不能以省略字段越过检查', () => {
  const template = parseImageWorkflowTemplate({
    schema: 'optisensus.image-workflow/v1',
    variables: [{ key: 'topic', required: true, defaultValue: '  ' }],
    promptTemplate: '主题 {{topic}}',
  })
  assert.throws(
    () => renderImageWorkflowItem(template, parseImageWorkflowConfig({ profileKey: 'image-default' }), {}),
    { code: 'IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID' },
  )
})

import { parseSeries } from '../src/image-workflows/series-response.ts'
import { readDesign } from '../src/image-workflows/assistant.ts'

test('IC-006 系列解析按原序过滤空项、截断、分行及空结果回退', () => {
  assert.deepEqual(
    parseSeries(
      '说明\n```json\n{"items":[{"prompt":" "},{"prompt":" 远景 "},{"title":" 海岸 ","prompt":"浪花"},{"prompt":"截断"}]}\n```',
      2,
      '海岸',
    ),
    [
      { title: '第 2 张', prompt: '远景' },
      { title: '海岸', prompt: '浪花' },
    ],
  )
  assert.deepEqual(parseSeries('1. 灯塔\n\n- 海鸥\n* 白云', 2, '海岸'), [
    { title: '第 1 张', prompt: '灯塔' },
    { title: '第 2 张', prompt: '海鸥' },
  ])
  assert.deepEqual(parseSeries('', 1, '海岸'), [
    { title: '第 1 张', prompt: '海岸\n\n系列图片：第 1 张，画面重点与其他图片保持差异。' },
  ])
})

test('IC-006 助手输出只保留审核用字段，模型指令不能改写配置节点或触发自动执行', () => {
  const result = readDesign(
    '说明：' +
      JSON.stringify({
        name: '风景',
        mode: 'multi_image_series',
        variables: [{ key: 'scene name', type: 'text' }],
        config: { promptTemplate: '画 {{scene_name}}', negativePrompt: '水印', model: 'ignore', count: 10 },
        seriesConfig: { targetCount: '6', reviewRequired: false, promptInstruction: '分镜' },
      }),
  )
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    template: {
      name: '风景',
      snapshot: {
        schema: 'optisensus.image-workflow/v1',
        variables: [{ key: 'scene_name', type: 'text', defaultValue: '' }],
        promptTemplate: '画 {{scene_name}}',
        negativePrompt: '水印',
        targetCount: 6,
        seriesInstruction: '分镜',
      },
    },
  })
})
