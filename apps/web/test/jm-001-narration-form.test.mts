import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildNarrationPayload, emptyNarrationForm, formFromTask } from '../lib/narration-form.ts'
import { parseTaskValue, parseModelsEnvelope } from '../lib/narration-parse.ts'
import { buildMergedUpdatePayload } from '../lib/narration-save-merge.ts'
import { roundSpending } from '../lib/narration-spending.ts'

test('新建口播任务拒绝无效微元，保留合法预算和小数语速', () => {
  const form = { ...emptyNarrationForm(), name: '口播', speed: '4.2' }
  const submit = (budget: string) => buildNarrationPayload({ ...form, budget }, undefined)
  for (const amount of [1, Number.MAX_SAFE_INTEGER]) {
    const result = submit(String(amount))
    assert.ok(result.ok)
    assert.equal(result.value.budget, amount)
    assert.equal(result.value.speed, 4.2)
  }
  for (const budget of [
    '0',
    '-1',
    '0.5',
    '1.5',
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
  assert.equal(original.budget, '0')
  const edit = (budget: string) =>
    buildMergedUpdatePayload({
      currentTask,
      form: { ...original, budget, script: '下午好。' },
      model: undefined,
      snapshot: undefined,
      segmentDrafts: [],
      prompts: null,
      shootingMode: 'tripod',
      wardrobe: '',
      promptDrafts: {},
    })
  for (const budget of [original.budget, '1.5', '1.0000000000000001', '9007199254740992'])
    assert.equal(edit(budget).ok, false, budget)
  const corrected = edit('1')
  assert.ok(corrected.ok)
  assert.equal(corrected.value.budget, 1)
  assert.equal(corrected.value.expectedVersion, 3)
  assert.equal(corrected.value.script, '下午好。')
  assert.equal(currentTask.budget, 0)
})

function spendingLedger(reserved: number, settled: number, reversed: number) {
  const net = settled - reversed
  return {
    reserved_total: reserved,
    actual_spent_total: net,
    gross_settled_total: settled,
    reversed_total: reversed,
    reconciliation: {
      balanced: true,
      ledger_reserved_total: reserved,
      task_reserved_total: reserved,
      ledger_settled_total: settled,
      task_settled_total: settled,
      ledger_reversed_total: reversed,
      task_reversed_total: reversed,
      ledger_net_total: net,
      task_net_total: net,
      diff_reserved: 0,
      diff_settled: 0,
      diff_reversed: 0,
      entry_count: 3,
    },
  }
}

test('本轮占用向上取整，旧支出保留小数，已花费扣除预留且只冲正一次', () => {
  assert.deepEqual(roundSpending(380.25, spendingLedger(200, 100, 20)), {
    used: '381',
    carried: '100.25',
    paid: '180.25',
  })
  assert.deepEqual(roundSpending(180.1, spendingLedger(0, 100, 20)), {
    used: '181',
    carried: '100.1',
    paid: '180.1',
  })
  assert.deepEqual(roundSpending(0, spendingLedger(0, 100, 100)), {
    used: '0',
    carried: '0',
    paid: '0',
  })
})

test('缺少支出、预留超过占用或账本不一致时不推算已花费', () => {
  const budget = spendingLedger(200, 100, 20)
  assert.equal(roundSpending(NaN, budget), null)
  assert.equal(roundSpending(279, budget), null)
  assert.equal(roundSpending(280, { ...budget, reversed_total: 0 }), null)
  budget.reconciliation.ledger_net_total = 0
  assert.equal(roundSpending(280, budget), null)
  budget.reconciliation.balanced = false
  assert.equal(roundSpending(280, budget), null)
})

test('新建默认 600 积分，微元独立，历史任务未设积分时不随保存回填', () => {
  const form = { ...emptyNarrationForm(), name: '口播' }
  const create = buildNarrationPayload(form, undefined)
  assert.ok(create.ok)
  assert.equal(create.value.credit_budget, 600)
  assert.equal(create.value.budget, 100)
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
    assert.equal(saved.value.budget, 731)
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
