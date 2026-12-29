import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildNarrationPayload, emptyNarrationForm, formFromTask } from '../lib/narration-form.ts'
import { parseTaskValue, parseModelsEnvelope } from '../lib/narration-parse.ts'
import { buildMergedUpdatePayload } from '../lib/narration-save-merge.ts'
import { budgetMoney, taskMoney, yuan } from '../lib/jm-cny.ts'

test('新建口播任务拒绝无效人民币金额，保留合法预算和小数语速', () => {
  const form = { ...emptyNarrationForm(), name: '口播', speed: '4.2' }
  const submit = (budgetCny: string) => buildNarrationPayload({ ...form, budgetCny }, undefined)
  for (const amount of ['0.000001', '0.500000', '1.500000', '9007199254.740991']) {
    const result = submit(amount)
    assert.ok(result.ok)
    assert.deepEqual(result.value.budget_cny, { currency: 'CNY', amount })
    assert.equal(Object.hasOwn(result.value, 'budget'), false)
    assert.equal(result.value.speed, 4.2)
  }
  for (const budget of [
    '0',
    '-1',
    '0.0000001',
    '9007199254.740992',
    '1.0000000000000001',
    '9007199254740992',
    'Infinity',
    'NaN',
    ' ',
  ]) {
    assert.equal(submit(budget).ok, false, budget)
  }
})

test('旧任务原额可读，预算修正前不生成编辑请求', () => {
  const currentTask = parseTaskValue({
    id: 'task',
    projectId: 'garden',
    kind: 'narration',
    name: '原任务',
    script: '早上好。',
    scene: '公园',
    speed: 4.2,
    budget: 0,
    spent: 0,
    libraryId: null,
    libraryName: null,
    materialRevision: null,
    modelProfileKey: null,
    modelConfigVersion: null,
    modelParameters: {},
    version: 3,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    segments: [],
    media: { person: null, voice: null },
  })
  assert.ok(currentTask)
  const original = formFromTask(currentTask, [])
  assert.equal(original.budgetCny, '')
  assert.equal(Object.hasOwn(original, 'budget'), false)
  const edit = (budget: string) =>
    buildMergedUpdatePayload({
      currentTask,
      form: { ...original, budgetCny: budget, script: '下午好。' },
      model: undefined,
      snapshot: undefined,
      segmentDrafts: [],
      prompts: null,
      shootingMode: 'tripod',
      wardrobe: '',
      promptDrafts: {},
    })
  for (const budget of [original.budgetCny, '0', '0.0000001', '1.0000000000000001', '9007199254740992'])
    assert.equal(edit(budget).ok, false, budget)
  const corrected = edit('0.000001')
  assert.ok(corrected.ok)
  assert.deepEqual(corrected.value.budget_cny, { currency: 'CNY', amount: '0.000001' })
  assert.equal(Object.hasOwn(corrected.value, 'budget'), false)
  assert.equal(corrected.value.expectedVersion, 3)
  assert.equal(corrected.value.script, '下午好。')
  assert.equal(currentTask.budget, 0)
})

test('旧支出含小数时保留原额，不从预留、结算或冲正推算人民币', () => {
  for (const spent of [380.25, 180.1, 0, 279, 280]) {
    const raw = { spent, budget: 500 }
    const money = taskMoney(raw)
    assert.deepEqual(money, {})
    assert.equal(yuan(money.spent_cny), '费用待核对')
    assert.equal(raw.spent, spent)
  }
})

test('已核实净额只读账本结果，缺币种、双字段冲突不推算实耗，零值可辨', () => {
  const ledger = { reserved_total: 200, gross_settled_total: 100, reversed_total: 20, actual_spent_total: 80 }
  const amount = { currency: 'CNY', amount: '0.000080' }
  const verified = { ...ledger, actual_spent_total_cny: amount }
  assert.equal(yuan(budgetMoney(verified).actual_spent_total_cny), '0.000080 元')
  assert.equal(yuan(budgetMoney(ledger).actual_spent_total_cny), '费用待核对')
  assert.equal(yuan(budgetMoney(verified).reserved_total_cny), '费用待核对')
  for (const actual_spent_total of [NaN, 0, 100, 280]) {
    assert.equal(budgetMoney({ ...verified, actual_spent_total }).actual_spent_total_cny, null)
  }
  const refunded = {
    ...ledger,
    reversed_total: 100,
    actual_spent_total: 0,
    actual_spent_total_cny: { currency: 'CNY', amount: '0.000000' },
  }
  assert.equal(yuan(budgetMoney(refunded).actual_spent_total_cny), '0.000000 元')
})

test('新建默认 600 积分，人民币预算独立，历史任务未设积分时不随保存回填', () => {
  const form = { ...emptyNarrationForm(), name: '口播' }
  const create = buildNarrationPayload(form, undefined)
  assert.ok(create.ok)
  assert.equal(create.value.credit_budget, 600)
  assert.deepEqual(create.value.budget_cny, { currency: 'CNY', amount: '100.000000' })
  assert.equal(Object.hasOwn(create.value, 'budget'), false)
  for (const creditBudget of ['', '0', '-1', '1.0000000000000001', '9007199254740992']) {
    assert.equal(buildNarrationPayload({ ...form, creditBudget }, undefined).ok, false, creditBudget)
  }
  for (const credit_budget of [undefined, null, 1, Number.MAX_SAFE_INTEGER]) {
    const task = parseTaskValue({
      ...create.value,
      id: 'draft',
      projectId: 'demo',
      kind: 'narration',
      credit_budget,
      budget: 731,
      budget_cny: { currency: 'CNY', amount: '0.000731' },
      spent: 0,
      libraryId: null,
      libraryName: null,
      materialRevision: null,
      modelConfigVersion: null,
      version: 2,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
      segments: [],
      media: { person: null, voice: null },
    })
    assert.ok(task)
    const saved = buildNarrationPayload(formFromTask(task, []), undefined)
    assert.ok(saved.ok)
    assert.deepEqual(saved.value.budget_cny, { currency: 'CNY', amount: '0.000731' })
    assert.equal(Object.hasOwn(saved.value, 'budget'), false)
    if (credit_budget == null) assert.ok(!Object.hasOwn(saved.value, 'credit_budget'))
    else assert.equal(saved.value.credit_budget, credit_budget)
  }
})

test('人民币原文独立校验，非法输入不回退到整数旧预算', () => {
  const form = { ...emptyNarrationForm(), name: '预算', budget: '700' }
  const submit = (budgetCny: string) => buildNarrationPayload({ ...form, budgetCny }, undefined)
  for (const text of ['', ' ', '1.0000000000000001', '1e2', '+1', '0', '9007199254.740992', ' 100'])
    assert.equal(submit(text).ok, false, text)
  for (const [text, amount] of [
    ['100', '100.000000'],
    ['3.2568', '3.256800'],
    ['0.000001', '0.000001'],
    ['9007199254.740991', '9007199254.740991'],
  ] as const) {
    const result = submit(text)
    assert.ok(result.ok)
    assert.equal('budget' in result.value, false)
    assert.deepEqual(result.value.budget_cny, { currency: 'CNY', amount })
    assert.equal(result.value.credit_budget, 600)
  }
})

test('JM-CNY 平台账户仅在金额与币种逐项一致时显示为元', () => {
  const totals = {
    limitAmount: 1000000,
    reservedAmount: 0,
    settledAmount: 0,
    reversedAmount: 0,
    availableAmount: 1000000,
  }
  const model = (amount: string) =>
    parseModelsEnvelope({
      status: 'ok',
      purpose: 'video.generate',
      models: [],
      budget: {
        totals,
        accounts: [
          {
            ...totals,
            model: 'video',
            unit: 'provider_fee_micros',
            version: 1,
            updatedAt: '2026-12-01',
            limit_amount_cny: { currency: 'CNY', amount },
            available_amount_cny: { currency: 'CNY', amount: '1.000000' },
            reserved_amount_cny: { currency: 'CNY', amount: '0.000000' },
            settled_amount_cny: { currency: 'CNY', amount: '0.000000' },
            reversed_amount_cny: { currency: 'CNY', amount: '0.000000' },
          },
        ],
      },
    })?.budget.accounts[0]
  assert.equal(model('1.000000')?.currency, 'CNY')
  assert.equal(model('1.000001')?.currency, undefined)
})

test('JM 模型列表允许合计超界，账户仍要求安全整数', () => {
  const account = {
    model: 'video',
    unit: 'total_tokens',
    version: 1,
    updatedAt: '2026-12-01',
    limitAmount: Number.MAX_SAFE_INTEGER,
    reservedAmount: 0,
    settledAmount: 0,
    reversedAmount: 0,
    availableAmount: Number.MAX_SAFE_INTEGER,
  }
  const totals = { ...account, limitAmount: null, availableAmount: null }
  const parse = (limitAmount: number | null) =>
    parseModelsEnvelope({
      status: 'ok',
      purpose: 'video.generate',
      models: [],
      budget: {
        totals,
        accounts: [account, { ...account, model: 'second', limitAmount, availableAmount: 1 }],
      },
    })
  assert.equal(parse(1)?.budget.accounts.length, 2)
  for (const invalid of [null, 0.5, Number.MAX_SAFE_INTEGER + 1]) assert.equal(parse(invalid), undefined)
})
