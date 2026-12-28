import { openingIdFor } from './support/permissions-http-flow.mts'
import { createHash } from 'node:crypto'
import { connectGeneratedClient } from '@optisensus/database'
import { seedLAsset } from '../../../infrastructure/database/support/mp-005-assets.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setup, imageWorkflowsPath } from './support/ic-006-image-workflow-support.mts'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'

let harness: ModelHarness
before(async () => {
  harness = await startModelHarness({ platform: true })
})
after(async () => {
  await harness?.close()
})

function submissions() {
  return harness.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
}

async function planner() {
  const state = await setup(harness, { profileKey: 'image-default' }, '海风')
  const { group } = state.sc
  seedLProfile(harness.simulator, group.namespace, {
    profileKey: 'design',
    modelId: 'ic-design',
    parameters: { temperature: { type: 'number' } },
  })
  await configureTestModelBudget(harness.base, group.account, {
    entitlementId: openingIdFor(group.namespace),
    workspaceId: group.workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: 'ic-design',
  })
  const draft = (body: object) =>
    harness.request(imageWorkflowsPath(state.sc, state.projectId) + '/drafts', {
      method: 'POST',
      cookie: group.account.cookie,
      body: { profileKey: 'design', prompt: '  海风\n 云  ', ...body },
    })
  const plan = (count: number, subject = '海风', idempotencyKey = 'plan-' + count) =>
    harness.request(imageWorkflowsPath(state.sc, state.projectId) + '/drafts', {
      method: 'POST',
      cookie: state.sc.group.account.cookie,
      body: {
        bindingId: state.bindingId,
        profileKey: 'design',
        idempotencyKey,
        count,
        variables: { subject },
      },
    })
  return { draft, state, plan }
}

// InfiniteCanvas upstream/service/workflow_agent.go workflowAgentMessages
test('专用词优先，显式缺失设置走短回退，非 JSON 回执不触发生图', async () => {
  const { draft } = await planner()
  const start = submissions().length
  for (const [systemPrompt, content] of [
    ['  专用\n  词  ', '专用\n  词'],
    ['', '你是一个创意工作流设计助手。根据用户描述生成一个JSON格式的工作流模板。'],
  ] as const) {
    const idempotencyKey = 'design-' + content.length
    const response = await draft({ systemPrompt, idempotencyKey })
    const last = submissions().at(-1)
    assert.ok(last)
    const { context, contractVersion, ...submission } = last.body as Record<string, unknown>
    assert.ok(context && contractVersion)
    assert.deepEqual(submission, {
      purpose: 'text.generate',
      profileKey: 'design',
      idempotencyKey,
      parameters: { temperature: 0.2 },
      input: {
        messages: [
          { role: 'system', content },
          { role: 'user', content: '海风\n 云' },
        ],
      },
    })
    assert.equal(response.status, 422)
  }
  assert.equal(submissions().length - start, 2)
})

async function seedReference(state: Awaited<ReturnType<typeof planner>>['state']) {
  const { namespace: ownerNamespace, workspaceId } = state.sc.group
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const bytes = Buffer.from(png, 'base64')
  const contentType = 'image/png'
  const versionId = harness.platform!.seedUnregisteredVersion({
    ownerNamespace,
    bytes,
    contentType,
    fileName: 'pixel.png',
  })
  const ref = { assetId: 'icw_pixel', versionId }
  const db = await connectGeneratedClient(
    'business',
    harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!,
  )
  try {
    await seedLAsset(db, {
      ...ref,
      ownerNamespace,
      workspaceId,
      projectId: state.projectId,
      contentType,
      digest: createHash('sha256').update(bytes).digest('hex'),
    })
  } finally {
    await db.$disconnect()
  }
  return { ownerNamespace, ref, png, bytes }
}

test('助手仅将已授权图片交给支持视觉的模型，文本在前，未授权不提交', async () => {
  const { state, draft } = await planner()
  const { ownerNamespace, ref, png, bytes } = await seedReference(state)
  const start = submissions().length
  const body = { references: [ref], systemPrompt: '看图', idempotencyKey: 'icw-ref' }
  assert.equal((await draft(body)).status, 422)
  harness.simulator.publish(ownerNamespace, 'design', { capabilities: ['text.generate', 'vision.analyze'] })
  assert.equal((await draft({ ...body, references: [{ ...ref, versionId: 'foreign' }] })).status, 403)
  assert.equal(submissions().length, start)
  const response = await draft(body)
  assert.equal(response.status, 422, response.text)
  assert.equal(submissions().length, start + 1)
  const sent = submissions().at(-1)?.body as { input: unknown; parameters: unknown }
  assert.ok(!JSON.stringify(sent).includes(png))
  assert.deepEqual(sent.parameters, { temperature: 0.2 })
  assert.deepEqual(sent.input, {
    messages: [
      { role: 'system', content: '看图' },
      {
        role: 'user',
        content: [
          { type: 'text', text: '海风\n 云' },
          {
            type: 'image_asset',
            sample: {
              assetVersionId: ref.versionId,
              digest: createHash('sha256').update(bytes).digest('hex'),
              mediaType: 'image/png',
            },
          },
        ],
      },
    ],
  })
})

// InfiniteCanvas creative-workflow-workspace.tsx:591–609、1892–1911
test('系列规划 1 和 20 的完整消息，边界外不调用，未提交不发图', async () => {
  const { plan } = await planner()
  const start = submissions().length
  for (const count of [0, 1.5, 21]) assert.equal((await plan(count)).status, 400)
  for (const count of [1, 20]) {
    const result = await plan(count)
    assert.equal(result.status, 200, result.text)
    const sent = submissions().at(-1)?.body as { parameters: unknown; input: unknown }
    assert.deepEqual(sent.parameters, {})
    assert.deepEqual(sent.input, {
      messages: [
        {
          role: 'user',
          content: `你是多图创作策划助手。请基于工作流信息，为同一主题生成一组互相连贯但画面重点不同的图片生成提示词。

必须只返回 JSON，不要 Markdown。JSON 结构为：{"items":[{"title":"第1张标题","prompt":"完整图片提示词"}]}。

目标张数：${count}

工作流名称：海风 模板

工作流分类：未分类

工作流描述：无

用户输入变量：
- subject: 海风
- style: 水彩

基础提示词：
水彩风格的海风

要求：每条 prompt 必须可以独立用于图片生成；保持统一主题、统一风格和连续叙事；避免重复构图；不要包含解释文字。`,
        },
      ],
    })
  }
  assert.equal(submissions().length - start, 2)
})

test('助手默认与缺失设置的 UTF-8 指纹来自 settings.go 和 workflow_agent.go', async () => {
  const { draft } = await planner()
  for (const [options, hash] of [
    [{}, '117140adf07d0dc1ba4b17b2241517c07d255129d8472f3b429afd4c486f6e8c'],
    [{ systemPrompt: '' }, '7ec0dc2965200912e0a516111650eac54bd5bfcfddc4b718d04fa19221c3896e'],
  ] as const) {
    const result = await draft({ ...options, idempotencyKey: 'digest-' + hash.slice(0, 8) })
    assert.equal(result.status, 422)
    const sent = submissions().at(-1)?.body as { input: { messages: [{ role: string; content: string }] } }
    assert.equal(sent.input.messages[0].role, 'system')
    assert.equal(createHash('sha256').update(sent.input.messages[0].content, 'utf8').digest('hex'), hash)
  }
})

// image.ts requestImageQuestion 与 requestGeminiText 的空回执提示，不能作为付费图片指令。
test('系列文本回执为空时显示原提示，不生成可直接消费的合成草稿', async () => {
  const { state, plan: request } = await planner()
  const plan = () => request(1, '云', 'empty-series')
  assert.equal((await plan()).status, 200)
  const op = harness.simulator.operations.findLast((entry) => entry.kind === 'submit')
  assert.ok(op)
  const invocation = harness.simulator.invocation(state.sc.group.namespace, op.invocationId)
  assert.ok(invocation)
  const start = harness.simulator.operations.length
  for (const text of ['', '  \n ']) {
    invocation.output = { text }
    const response = await plan()
    assert.equal(response.status, 422, response.text)
    assert.deepEqual(response.body, { code: 'IMAGE_WORKFLOW_TEMPLATE_INVALID', message: '没有返回内容' })
  }
  assert.equal(harness.simulator.operations.length, start)
})
