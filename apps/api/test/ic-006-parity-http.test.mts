import { openingIdFor } from './support/permissions-http-flow.mts'
import { setup, startRun, runOf, imageWorkflowsPath } from './support/ic-006-image-workflow-support.mts'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'

let harness: ModelHarness
before(async () => {
  harness = await startModelHarness()
})
after(async () => {
  await harness?.close()
})

function submissions() {
  return harness.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
}

test('IC-006 每项两张按原版逐张派单并独立归档，重放不重复派单', async () => {
  const state = await setup(harness, { profileKey: 'image-default', count: 2, aspectRatio: '9:16' }, 'split')
  harness.simulator.publish(state.sc.group.namespace, 'image-default', {
    parameters: { prompt: { type: 'string', required: true } },
  })
  const beforeCount = submissions().length
  const run = runOf(await startRun(harness, state, 'split-ic006'), 202)
  assert.equal(submissions().length - beforeCount, 4)
  assert.deepEqual(
    run.items.map((item) => item.prompt),
    ['水彩风格的湖面', '水彩风格的湖面', '油画风格的山峦', '油画风格的山峦'],
  )
  const dispatched = submissions()
    .slice(beforeCount)
    .map((r) => r.body as { input: unknown; parameters: unknown; idempotencyKey: string })
  assert.deepEqual(
    dispatched.map((r) => r.parameters),
    ['水彩风格的湖面', '水彩风格的湖面', '油画风格的山峦', '油画风格的山峦'].map((prompt) => ({ prompt })),
  )
  for (const request of dispatched)
    assert.deepEqual(request.input, {
      generation: { kind: 'image', count: 1, aspectRatio: '9:16', references: [] },
    })
  assert.equal(new Set(dispatched.map((r) => r.idempotencyKey)).size, 4)
  assert.equal(new Set(run.items.map((item) => item.invocation?.invocationId)).size, 4)
  for (const item of run.items) assert.equal(item.result?.registered.length, 1)
  assert.equal(runOf(await startRun(harness, state, 'split-ic006')).runId, run.runId)
  assert.equal(submissions().length - beforeCount, 4)
})

async function planning() {
  const state = await setup(harness, { profileKey: 'image-default' }, '海岸')
  const { group } = state.sc
  seedLProfile(harness.simulator, group.namespace, {
    profileKey: 'planner',
    modelId: 'ic-planner',
    parameters: { temperature: { type: 'number' } },
  })
  await configureTestModelBudget(harness.base, group.account, {
    entitlementId: openingIdFor(group.namespace),
    workspaceId: group.workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: 'ic-planner',
  })
  return {
    post: (body: unknown) =>
      harness.request(imageWorkflowsPath(state.sc, state.projectId) + '/drafts', {
        cookie: group.account.cookie,
        method: 'POST',
        body,
      }),
    bindingId: state.bindingId,
  }
}

// creative-workflow-workspace.tsx 590–609, 1892–1912
test('IC-006 系列规划只发文本，完整保留变量、空行和模板正文', async () => {
  const { post, bindingId } = await planning()
  const start = submissions().length
  const response = await post({
    bindingId,
    profileKey: 'planner',
    idempotencyKey: 'ic-plan-1',
    variables: { subject: '海岸\n落日' },
    count: 3,
    instruction: '远景 → 特写',
    systemPrompt: '  规划  ',
  })
  assert.equal(response.status, 200, response.text)
  assert.deepEqual(response.body, { drafts: [{ title: '第 1 张', prompt: 'synthetic:ic-planner:v1' }] })
  assert.equal(submissions().length - start, 1)
  const body = submissions()[start]?.body as { input: unknown; parameters: unknown }
  assert.deepEqual(body.parameters, {})
  assert.deepEqual(body.input, {
    messages: [
      { role: 'system', content: '规划' },
      {
        role: 'user',
        content: `你是多图创作策划助手。请基于工作流信息，为同一主题生成一组互相连贯但画面重点不同的图片生成提示词。

必须只返回 JSON，不要 Markdown。JSON 结构为：{"items":[{"title":"第1张标题","prompt":"完整图片提示词"}]}。

目标张数：3

工作流名称：海岸 模板

工作流分类：未分类

工作流描述：无

系列拆分规则：远景 → 特写

用户输入变量：
- subject: 海岸
落日
- style: 水彩

基础提示词：
水彩风格的海岸
落日

要求：每条 prompt 必须可以独立用于图片生成；保持统一主题、统一风格和连续叙事；避免重复构图；不要包含解释文字。`,
      },
    ],
  })
})

test('IC-006 助手使用公开默认完整系统词，拒绝非 JSON 草稿，不自动执行', async () => {
  const { post } = await planning()
  const start = submissions().length
  const response = await post({
    profileKey: 'planner',
    idempotencyKey: 'ic-design-1',
    prompt: '  海岸\n系列  ',
  })
  assert.equal(submissions().length - start, 1)
  const body = submissions()[start]?.body as { input: unknown; parameters: unknown }
  assert.deepEqual(body.parameters, { temperature: 0.2 })
  assert.deepEqual(body.input, {
    messages: [
      {
        role: 'system',
        content: `你是一个用于创建图片创作工作流的产品设计助理。请根据用户需求输出严格 JSON，不要输出 Markdown。
目标：把用户的自然语言需求整理为一个可复用的图片生成工作流。
要求：
1. 工作流必须面向同类型批量创作，变量字段要少而明确。
2. 变量名使用 snake_case，label 使用中文。
3. promptTemplate 必须使用 {{variable_name}} 引用变量。
4. 如果用户需要"多张、系列、组图、文章配图、海报组、写真组、方案集"，mode 使用 multi_image_series；否则使用 single_image。
5. config 只输出必要配置，apiMode 可为 responses、images 或 chat。
6. variables 支持 text、textarea、number、select、boolean。
7. select 类型的 options 必须是字符串数组。
8. 多图工作流必须输出 seriesConfig，用于先生成多条图片提示词草稿。
9. 输出 JSON 结构：
{
  "name": "工作流名称",
  "category": "分类",
  "description": "一句话描述",
  "mode": "single_image",
  "variables": [
    {"key":"product_name","label":"产品名称","type":"text","required":true,"defaultValue":"","options":[]}
  ],
  "config": {
    "promptTemplate": "生成提示词模板",
    "systemPrompt": "系统提示词，可空",
    "model": "",
    "apiMode": "responses",
    "size": "auto",
    "quality": "auto",
    "count": "1",
    "outputFormat": "png",
    "timeout": 600
  },
  "seriesConfig": {
    "targetCount": "4",
    "promptInstruction": "多图拆分规则，可空",
    "reviewRequired": true,
    "concurrency": "3"
  },
  "warnings": []
}`,
      },
      { role: 'user', content: '海岸\n系列' },
    ],
  })
  assert.equal(response.status, 422)
})

test('IC-006 审核系列按独立正文各出一张，配置数量和 prompt 不覆盖草稿', async () => {
  const state = await setup(
    harness,
    { profileKey: 'reviewed', count: 3, aspectRatio: '9:16', parameters: { prompt: '配置 {{subject}}' } },
    'reviewed',
  )
  seedLProfile(harness.simulator, state.sc.group.namespace, {
    profileKey: 'reviewed',
    modelId: 'vendor-l-image-v1',
    purpose: 'media.generate',
    capabilities: ['generation.image'],
    parameters: { prompt: { type: 'string', required: true } },
    generation: {
      kinds: ['image'],
      aspectRatios: ['9:16'],
      resolutions: [],
      maxCount: 4,
      referenceRoles: [],
      maxReferences: 0,
      workflows: [],
    },
  })
  const post = (first: string) =>
    harness.request(imageWorkflowsPath(state.sc, state.projectId) + '/runs', {
      method: 'POST',
      cookie: state.sc.group.account.cookie,
      body: {
        bindingId: state.bindingId,
        idempotencyKey: 'reviewed-ic006',
        items: [first, ' 近景\n保留 $& '].map((seriesPrompt) => ({
          variables: { subject: '湖' },
          seriesPrompt,
        })),
      },
    })
  const start = submissions().length
  const run = runOf(await post(' 远景 '), 202)
  assert.deepEqual(
    run.items.map((item) => item.prompt),
    ['远景', '近景\n保留 $&'],
  )
  assert.equal((await post('改动')).status, 409)
  assert.deepEqual(
    submissions()
      .slice(start)
      .map((r) => {
        const body = r.body as { input: unknown; parameters: unknown }
        return [body.input, body.parameters]
      }),
    ['远景', '近景\n保留 $&'].map((prompt) => [
      { generation: { kind: 'image', references: [], aspectRatio: '9:16', count: 1 } },
      { prompt },
    ]),
  )
})

test('IC-006 主动重试只派失败项一次，保留原回执，重复点击不加单', async () => {
  const state = await setup(harness, { profileKey: 'image-default' }, 'retry')
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  const run = runOf(await startRun(harness, state, 'retry-ic006'), 202)
  assert.equal(run.status, 'partial')
  const start = submissions().length
  const retry = (index: number) =>
    harness.request(
      imageWorkflowsPath(state.sc, state.projectId) +
        '/runs/' +
        run.runId +
        '/items/' +
        run.items[index]!.itemId +
        '/retry',
      { method: 'POST', cookie: state.sc.group.account.cookie, body: {} },
    )
  const retried = runOf(await retry(0))
  assert.deepEqual(retried.items.slice(0, 2), run.items)
  assert.equal(retried.items[2]?.prompt, '水彩风格的湖面')
  assert.equal(retried.items[2]?.status, 'succeeded')
  assert.deepEqual(runOf(await retry(0)).items, retried.items)
  assert.equal((await retry(1)).status, 409)
  assert.equal(submissions().length - start, 1)
})

test('IC-006 失败项重试遇限流，重复点击不越过查单再次派发', async () => {
  const state = await setup(harness, { profileKey: 'image-default', aspectRatio: '16:9' }, 'limited')
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  const run = runOf(await startRun(harness, state, 'limited-ic006'), 202)
  const start = submissions().length
  const path =
    imageWorkflowsPath(state.sc, state.projectId) +
    '/runs/' +
    run.runId +
    '/items/' +
    run.items[0]!.itemId +
    '/retry'
  const retry = () =>
    harness.request(path, { method: 'POST', cookie: state.sc.group.account.cookie, body: {} })
  harness.simulator.failNextSubmit(429, 'MODEL_RATE_LIMITED')
  assert.equal(runOf(await retry()).items[2]?.status, 'pending')
  assert.equal(runOf(await retry()).items[2]?.status, 'pending')
  assert.equal(submissions().length - start, 1)
})
