import { createHash } from 'node:crypto'
import { withWorkflowGate } from './support/image-workflow-gate.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  activeHarness as harness,
  useBudgetHarness,
  putBudget,
  createRule,
  FEE,
  summary,
} from './support/budgeted-call-http-fixtures.mts'
import {
  templateSnapshot,
  createTemplate,
  imageWorkflowsPath,
  setup,
  runOf,
  type Setup,
} from './support/ic-006-image-workflow-support.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'

useBudgetHarness()

function submissions() {
  return harness.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
}

function sent() {
  return submissions().at(-1)?.body as {
    expectedModel?: { modelId: string; configVersion: number }
    parameters: { prompt: string }
    input: { messages: { role: string; content: string }[] }
  }
}

async function configure(state: Setup, workflow: string, workflowAgent = '') {
  const result = await harness.api(state.sc, '/system-prompts', {
    method: 'PUT',
    body: { workflow, workflowAgent, image: '禁止混入图片节点', text: '禁止混入文本节点', video: '' },
  })
  assert.equal(result.status, 200)
}

async function scenario() {
  const state = await setup(harness, { profileKey: 'image-default', aspectRatio: '1:1' }, '海景')
  const { sc, projectId } = state
  const modelId = 'qa73-' + projectId
  seedLProfile(harness.simulator, sc.group.namespace, {
    profileKey: 'planning',
    modelId,
    parameters: { temperature: { type: 'number' } },
  })
  await putBudget(sc, modelId, FEE, 2000)
  await createRule(sc, 'model_invocation', 'text.generate', modelId, [{ unit: FEE, estimateAmount: 100 }])
  const post = (path: string, body: object, cookie = sc.group.account.cookie) =>
    harness.request(imageWorkflowsPath(sc, projectId) + path, { method: 'POST', cookie, body })
  const plan = (key: string, cookie?: string) =>
    post(
      '/drafts',
      {
        bindingId: state.bindingId,
        profileKey: 'planning',
        count: 1,
        variables: { subject: '海岸' },
        systemPrompt: '',
        idempotencyKey: key,
      },
      cookie,
    )
  return { state, post, plan, modelId }
}

test('IC-006 系列规划读取本空间 workflow，系统消息只前置一次并锁定模型', async () => {
  const { state, plan, modelId } = await scenario()
  await configure(state, '  画面\n维持  连贯  ', '另一项')
  const result = await plan('qa73-plan')
  assert.equal(result.status, 200, result.text)
  const { input, expectedModel } = sent()
  assert.deepEqual(input.messages[0], { role: 'system', content: '画面\n维持  连贯' })
  assert.equal(input.messages.length, 2)
  assert.equal(input.messages[1]?.role, 'user')
  assert.ok(!input.messages[1]?.content.includes('维持'))
  assert.deepEqual(expectedModel, { modelId, configVersion: 1 })
})

async function pictures(sharedModel?: string) {
  const { state, post } = await scenario()
  const modelId = sharedModel ?? 'pic-' + state.projectId
  harness.simulator.publish(state.sc.group.namespace, 'image-default', {
    modelId,
    parameters: { prompt: { type: 'string', required: true } },
  })
  await putBudget(state.sc, modelId, FEE, 1000)
  await createRule(state.sc, 'model_invocation', 'media.generate', modelId, [
    { unit: FEE, estimateAmount: 100 },
  ])
  const request = {
    bindingId: state.bindingId,
    idempotencyKey: 'qa73-run',
    item: { variables: { subject: '海岸' } },
  }
  return { state, post, request, modelId }
}

test('IC-006 出图冻结工作空间词、模型及回执，改词重启重放不换输入不重复计量', async () => {
  const { state, post, request, modelId } = await pictures()
  await configure(state, '  水墨\n留白  ')
  const before = submissions().length
  const first = runOf(await post('/runs', request), 202)
  assert.equal(first.status, 'succeeded')
  assert.equal(sent().parameters.prompt, '水墨\n留白\n\n水彩风格的海岸')
  assert.deepEqual(sent().expectedModel, { modelId, configVersion: 2 })
  const ledger = await summary(state.sc)
  assert.equal(ledger.totals.settledAmount, 80)
  await configure(state, '替换词')
  await harness.restart()
  assert.deepEqual(runOf(await post('/runs', request)), first)
  assert.equal(submissions().length, before + 1)
  assert.deepEqual((await summary(state.sc)).ledgerEntries, ledger.ledgerEntries)
  const next = runOf(await post('/runs', { ...request, idempotencyKey: 'qa73-next' }), 202)
  assert.equal(next.status, 'succeeded')
  assert.equal(sent().parameters.prompt, '替换词\n\n水彩风格的海岸')
})

test('IC-006 系列草稿预览与提交共用最终参数，管理员改词后旧预览拒绝派发', async () => {
  const { state, post, request } = await pictures()
  const input = { ...request, item: { ...request.item, seriesPrompt: '  提交前编辑 🌊  ' } }
  const preview = async () => {
    const result = await post('/runs/preview', input)
    assert.equal(result.status, 200, result.text)
    return result.body as { previewFingerprint: string; items: { prompt: string }[] }
  }
  await configure(state, ' 晨光 ')
  const before = submissions().length
  const first = await preview()
  assert.equal(first.items[0]?.prompt, '晨光\n\n提交前编辑 🌊')
  assert.match(first.previewFingerprint, /^[a-f0-9]{64}$/u)
  assert.equal((await preview()).previewFingerprint, first.previewFingerprint)
  await configure(state, ' 暮色 ')
  const next = await preview()
  assert.notEqual(next.previewFingerprint, first.previewFingerprint)
  const submit = (previewFingerprint: string) => post('/runs', { ...input, previewFingerprint })
  assert.equal((await submit(first.previewFingerprint)).status, 409)
  assert.equal(submissions().length, before)
  const result = runOf(await submit(next.previewFingerprint), 202)
  assert.equal(result.status, 'succeeded')
  assert.equal(sent().parameters.prompt, '暮色\n\n提交前编辑 🌊')
  assert.equal(next.items[0]?.prompt, sent().parameters.prompt)
  await configure(state, '又变了')
  assert.deepEqual(runOf(await submit(next.previewFingerprint)), result)
  assert.equal(submissions().length, before + 1)
})

test('IC-006 空系统词预览后首次配置，旧指纹拒绝且重新预览才放行', async () => {
  const { state, post, request } = await pictures()
  const before = submissions().length
  const emptyResult = await post('/runs/preview', request)
  assert.equal(emptyResult.status, 200, emptyResult.text)
  const empty = emptyResult.body as {
    previewFingerprint: string
    acceptsPrompt: boolean
    hasSystemPrompt: boolean
    items: { prompt: string }[]
  }
  assert.equal(empty.acceptsPrompt, true)
  assert.equal(empty.hasSystemPrompt, false)
  assert.equal(empty.items[0]?.prompt, '水彩风格的海岸')
  await configure(state, '首次配置')
  const configuredResult = await post('/runs/preview', request)
  assert.equal(configuredResult.status, 200, configuredResult.text)
  const configured = configuredResult.body as {
    previewFingerprint: string
    acceptsPrompt: boolean
    hasSystemPrompt: boolean
    items: { prompt: string }[]
  }
  assert.equal(configured.acceptsPrompt, true)
  assert.equal(configured.hasSystemPrompt, true)
  assert.equal(configured.items[0]?.prompt, '首次配置\n\n水彩风格的海岸')
  assert.notEqual(configured.previewFingerprint, empty.previewFingerprint)
  const stale = await post('/runs', { ...request, previewFingerprint: empty.previewFingerprint })
  assert.equal(stale.status, 409, stale.text)
  assert.equal(submissions().length, before)
  assert.equal((await summary(state.sc)).reservations.length, 0)
  const saved = runOf(
    await post('/runs', { ...request, previewFingerprint: configured.previewFingerprint }),
    202,
  )
  assert.equal(saved.status, 'succeeded')
  assert.equal(sent().parameters.prompt, configured.items[0]?.prompt)
  assert.equal(submissions().length, before + 1)
})

test('IC-006 无系统词时兼容不接收提示词的图片模型，预览不伪造实发词', async () => {
  const { state, post, request, modelId } = await pictures()
  harness.simulator.publish(state.sc.group.namespace, 'image-default', { modelId, parameters: {} })
  const before = submissions().length
  const result = await post('/runs/preview', request)
  assert.equal(result.status, 200, result.text)
  const preview = result.body as {
    acceptsPrompt: boolean
    hasSystemPrompt: boolean
    previewFingerprint: string
    items: { prompt: string }[]
  }
  assert.equal(preview.acceptsPrompt, false)
  assert.equal(preview.hasSystemPrompt, false)
  assert.equal(preview.items[0]?.prompt, '水彩风格的海岸')
  const run = runOf(await post('/runs', { ...request, previewFingerprint: preview.previewFingerprint }), 202)
  assert.equal(run.status, 'succeeded')
  assert.equal(submissions().length, before + 1)
  const sent = submissions().at(-1)?.body as {
    expectedModel?: unknown
    parameters: Record<string, unknown>
  }
  assert.equal(sent.expectedModel, undefined)
  assert.equal(Object.hasOwn(sent.parameters, 'prompt'), false)
})

test('IC-006 助手使用工作空间长 Unicode 系统词，清空恢复原版默认指纹，未授权不发单', async () => {
  const { state, post, modelId, plan } = await scenario()
  const viewer = await harness.addViewer(state.sc)
  const other = await harness.newScenario('ic')
  const text = '保持\n' + '🌄汉字e\u0301'.repeat(900) + '末尾'
  await configure(state, '不同规划词', ' \n' + text + '  ')
  const design = (idempotencyKey: string, cookie?: string) =>
    post('/drafts', { profileKey: 'planning', idempotencyKey, prompt: '设计风景' }, cookie)
  const before = submissions().length
  for (const cookie of [viewer.cookie, other.group.account.cookie]) {
    assert.equal((await design('qa73-deny', cookie)).status, 403)
    assert.equal((await plan('qa73-deny-plan', cookie)).status, 403)
  }
  assert.equal(submissions().length, before)
  // 合成模型默认返回普通文本，助手拒绝将其解析为可用模板。
  assert.equal((await design('qa73-agent')).status, 422)
  assert.deepEqual(sent().expectedModel, { modelId, configVersion: 1 })
  assert.deepEqual(sent().input.messages, [
    { role: 'system', content: text },
    { role: 'user', content: '设计风景' },
  ])
  await configure(state, '', ' \n ')
  assert.equal((await design('qa73-agent-cleared')).status, 422)
  assert.equal(sent().expectedModel, undefined)
  assert.equal(
    createHash('sha256').update(sent().input.messages[0]!.content).digest('hex'),
    '117140adf07d0dc1ba4b17b2241517c07d255129d8472f3b429afd4c486f6e8c',
  )
  assert.equal((await plan('qa73-clear')).status, 200)
  assert.deepEqual(
    sent().input.messages.map((m) => m.role),
    ['user'],
  )
})

test('IC-006 模板自带系统词覆盖工作空间，系列仅加一次前缀，跨空间与只读预览受限', async () => {
  const { state, post, request } = await pictures()
  await configure(state, '工作空间词')
  const template = await createTemplate(harness, state.sc, '自有词', {
    ...templateSnapshot,
    systemPrompt: '  模板风格  ',
  })
  const result = await post('/bindings', {
    templateId: template.templateId,
    templateVersion: 1,
    canvasId: state.canvasId,
    nodeId: 'config-node',
    expectedCanvasVersion: 2,
  })
  assert.equal(result.status, 201, result.text)
  const { binding } = result.body as { binding: { bindingId: string } }
  const input = {
    ...request,
    bindingId: binding.bindingId,
    item: { ...request.item, seriesPrompt: '  海边\n云纹 ' },
  }
  const other = await harness.newScenario('ic')
  const viewer = await harness.addViewer(state.sc)
  for (const cookie of [viewer.cookie, other.group.account.cookie]) {
    assert.equal((await post('/runs/preview', input, cookie)).status, 403)
    assert.equal((await post('/runs', input, cookie)).status, 403)
  }
  assert.equal(runOf(await post('/runs', input), 202).status, 'succeeded')
  assert.equal(sent().parameters.prompt, '模板风格\n\n海边\n云纹')
})

test('IC-006 回执丢失后改词并重启，查回原图且不重复消费', async () => {
  const { state, post, request } = await pictures()
  await configure(state, '旧配置')
  const before = submissions().length
  harness.simulator.loseNextResponseAfterCommit()
  const pending = runOf(await post('/runs', request), 202)
  assert.equal(pending.items[0]?.status, 'pending')
  assert.equal(sent().parameters.prompt, '旧配置\n\n水彩风格的海岸')
  await configure(state, '新配置')
  await harness.restart()
  const recovered = runOf(await post('/runs', request))
  assert.equal(recovered.runId, pending.runId)
  assert.equal(recovered.status, 'succeeded')
  assert.equal(recovered.items[0]?.result?.registered.length, 1)
  assert.equal(submissions().length, before + 1)
  const usage = await summary(state.sc)
  assert.equal(usage.reservations.length, 1)
  assert.equal(usage.totals.settledAmount, 80)
})

test('IC-006 送单途中同名模型重新发布，锁定版本拒绝改用新配置', async () => {
  const { state, post, request, modelId } = await pictures()
  await configure(state, '版本锁')
  const result = await withWorkflowGate(
    harness,
    '/v1/models/invocations',
    () => post('/runs', request),
    async () => {
      harness.simulator.publish(state.sc.group.namespace, 'image-default', { modelId })
    },
  )
  const run = runOf(result, 202)
  assert.equal(run.items[0]?.error?.code, 'MODEL_CONFIG_CHANGED')
  assert.equal(run.items[0]?.result, null)
  assert.equal((await summary(state.sc)).totals.settledAmount, 0)
})

test('IC-006 规划已受理后改词并重启，同键不得换入新请求', async () => {
  const { state, plan } = await scenario()
  await configure(state, '第一版')
  const result = await plan('qa73-draft-replay')
  assert.equal(result.status, 200, result.text)
  const count = submissions().length
  const billed = await summary(state.sc)
  await configure(state, '第二版')
  await harness.restart()
  const retry = await plan('qa73-draft-replay')
  assert.equal(retry.status, 409, retry.text)
  assert.equal(submissions().length, count)
  assert.deepEqual((await summary(state.sc)).ledgerEntries, billed.ledgerEntries)
})

test('IC-006 查单回执版本不符时拒收，恢复后只取原单', async () => {
  const { state, post, request } = await pictures()
  await configure(state, '核验版本')
  const before = submissions().length
  harness.simulator.loseNextResponseAfterCommit()
  const pending = runOf(await post('/runs', request), 202)
  assert.equal(pending.items[0]?.status, 'pending')
  const op = harness.simulator.operations.filter((entry) => entry.kind === 'submit').at(-1)!
  const receipt = harness.simulator.invocation(state.sc.group.namespace, op.invocationId)!
  const version = receipt.configVersion
  try {
    Object.assign(receipt, { configVersion: version + 1 })
    const invalid = await post('/runs', request)
    assert.equal(invalid.status, 502, invalid.text)
  } finally {
    Object.assign(receipt, { configVersion: version })
  }
  const recovered = runOf(await post('/runs', request))
  assert.equal(recovered.items[0]?.invocation?.invocationId, op.invocationId)
  assert.equal(recovered.status, 'succeeded')
  assert.equal(submissions().length, before + 1)
})

test('IC-006 两个空间同键独立出图，长 Unicode 预览和实际输入一致', async () => {
  const a = await pictures()
  // 两个工作空间共用同一个模拟模型目录，各自在本空间建立规则。
  const b = await pictures(a.modelId)
  const long = '日出🌅e\u0301'.repeat(820)
  await configure(a.state, long)
  await configure(b.state, '月升')
  for (const [workspace, expected] of [
    [b, '月升'],
    [a, long],
  ] as const) {
    const { post, request } = workspace
    const preview = await post('/runs/preview', request)
    assert.equal(preview.status, 200)
    const { previewFingerprint, items } = preview.body as {
      previewFingerprint: string
      items: { prompt: string }[]
    }
    assert.equal(items[0]?.prompt, expected + '\n\n水彩风格的海岸')
    const run = runOf(await post('/runs', { ...request, previewFingerprint }), 202)
    assert.equal(run.status, 'succeeded', JSON.stringify(run.items[0]?.error))
    assert.equal(sent().parameters.prompt, items[0]?.prompt)
  }
})

test('IC-006 拼接后超过图片模型上限，预览与送单均拒绝且不截断', async () => {
  const { state, post, request, modelId } = await pictures()
  harness.simulator.publish(state.sc.group.namespace, 'image-default', {
    modelId,
    parameters: { prompt: { type: 'string', required: true, maxLength: 10 } },
  })
  await configure(state, '日出海面🌅')
  const before = submissions().length
  for (const path of ['/runs/preview', '/runs']) {
    const result = await post(path, request)
    assert.equal(result.status, 422, result.text)
  }
  assert.equal(submissions().length, before)
  assert.equal((await summary(state.sc)).reservations.length, 0)
})
