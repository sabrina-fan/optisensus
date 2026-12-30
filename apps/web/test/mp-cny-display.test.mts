import { parseStudioJob } from '../lib/frame-studio-api.ts'
import { proxyToBusinessApi } from '../lib/identity-proxy.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseUsageSummary } from '../lib/integration-parsers.ts'
import { parseReservation } from '../lib/frame-jobs-parse-parts.ts'
import {
  billingTermText,
  legacyBillingTerms,
} from '../app/workbench/[workbench]/projects/[projectId]/books/studio-creation-model.ts'
import { parseModelInvocation } from '../lib/model-settings-model.ts'
import { parseCnyInput, readCny, formatCny, cnyFromMicros } from '../lib/cny.ts'
import { budgetTotalsByUnit, displayAccount } from '../lib/usage-units.ts'
import { usageText } from '../lib/usage-amount.ts'
import { parseRuns } from '../lib/book-studio-creation-client.ts'

const cny = (amount: string) => ({ currency: 'CNY' as const, amount })
const unit = 'provider_fee_micros'
const totals = {
  limitAmount: 100000000,
  reservedAmount: 5000000,
  settledAmount: 3256800,
  reversedAmount: 0,
  availableAmount: 91743200,
}
const account = { id: 'user', unit, ...totals }
const ledger = {
  id: 'row',
  unit,
  taskId: 'a',
  kind: 'release',
  reason: null,
  reservationId: 'r',
  reservedDelta: -1,
  settledDelta: 0,
  reversedDelta: 0,
}
const summary = {
  status: 'ok',
  totals,
  counts: { accounts: 1, reservations: 0, ledgerEntries: 1 },
  accounts: [account],
  reservations: [],
  ledgerEntries: [ledger],
}

test('MP-CNY 公共账本拒绝额度冲突、错币与跨单位金额', () => {
  for (const patch of [
    { limitAmountCny: cny('99.000000') },
    { limitAmountCny: { currency: 'USD', amount: '100.000000' } },
    { unit: 'compute_ms', limitAmountCny: cny('100.000000') },
    { reservedAmountCny: null },
    { availableAmountCny: cny('-1.000000') },
  ])
    assert.equal(parseUsageSummary({ ...summary, accounts: [{ ...account, ...patch }] }), undefined)
  assert.equal(
    parseUsageSummary({ ...summary, ledgerEntries: [{ ...ledger, reservedDeltaCny: cny('-0.000000') }] }),
    undefined,
  )
})

test('MP-CNY 图书预估按元展示，时间和 Token 不换算', () => {
  const term = { unit, estimateAmount: 3256800, multiplierNumerator: 1, multiplierDenominator: 1 }
  assert.match(billingTermText(term), /3\.256800 元/u)
  assert.doesNotMatch(billingTermText({ ...term, unit: 'compute_ms' }), /元/u)
})

test('MP-CNY 图书双字段核对后保留旧单位，币种未知不换算', () => {
  const term = { unit, estimateAmount: 2400, multiplierNumerator: 1, multiplierDenominator: 1 }
  const verified = { ...term, feeCurrency: 'CNY', estimateAmountCny: cny('0.002400') }
  const unverified = { ...term, feeCurrency: null, estimateAmountCny: null }
  for (const row of [verified, unverified]) {
    assert.deepEqual(legacyBillingTerms([row]), ['供应商费用（微元）：按预估 2400 预留，按实际用量结算'])
  }
  assert.equal(billingTermText(unverified), '预估金额待核对')
  assert.deepEqual(legacyBillingTerms([{ ...verified, estimateAmount: 23 }]), [])
})

test('MP-CNY 取帧拒绝不一致的结算双字段', () => {
  const frame = {
    unit,
    reservationId: 'r',
    model: 'frame',
    status: 'settled',
    estimatedAmount: 1,
    measuredQuantity: null,
    settledAmount: 1,
    settledAmountCny: cny('0.000002'),
    reversedAmount: 0,
    releaseReason: null,
    executionId: null,
    usageId: null,
  }
  assert.equal(parseReservation(frame), undefined)
})

function invocation(usage: unknown) {
  return parseModelInvocation({
    invocationId: 'i',
    status: 'succeeded',
    purpose: 'text.generate',
    profileKey: 'demo',
    configVersion: 1,
    provider: 'local',
    modelId: 'demo',
    credentialAlias: 'demo',
    parameters: {},
    inputDigest: 'sha256:demo',
    providerRequestId: 'req',
    cancelRequested: false,
    output: { text: '完成' },
    error: null,
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:01.000Z',
    completedAt: '2026-12-25T00:00:01.000Z',
    usage,
  })
}

test('MP-CNY 模型用量区分未知与零，拒绝回执冲突', () => {
  for (const providerFeeCny of [null, cny('0.000000'), cny('999999999999.999999')]) {
    const usage = { totalTokens: 3, providerFeeCny }
    assert.deepEqual(invocation(usage)?.usage, usage)
  }
  assert.equal(invocation({ providerFeeMicros: 80, providerFeeCny: cny('0.000081') }), undefined)
})

test('MP-CNY 原文按 DECIMAL(18,6) 校验，旧微元只接受安全整数', () => {
  for (const [raw, amount] of [
    ['0', '0.000000'],
    ['0.000001', '0.000001'],
    ['3.2568', '3.256800'],
    ['100', '100.000000'],
    ['999999999999.999999', '999999999999.999999'],
  ] as const) {
    assert.deepEqual(parseCnyInput(raw), cny(amount))
    assert.equal(formatCny(parseCnyInput(raw)), amount + ' 元')
  }
  for (const raw of [
    '',
    '+0',
    '-0',
    '-1',
    '00',
    '01',
    '1.',
    '.1',
    '1e0',
    ' 1',
    '1 ',
    '1\n',
    '０',
    '1.0000000',
    '1.0000000000000001',
    '1000000000000',
  ]) {
    assert.equal(parseCnyInput(raw), undefined, raw)
  }
  assert.deepEqual(cnyFromMicros(3256800), cny('3.256800'))
  assert.deepEqual(cnyFromMicros(Number.MAX_SAFE_INTEGER), cny('9007199254.740991'))
  for (const amount of [0.1, -1, Infinity, Number.MAX_SAFE_INTEGER + 1])
    assert.equal(cnyFromMicros(amount), undefined)
  assert.equal(readCny(null, 0), undefined)
  assert.equal(readCny(null, undefined), null)
  assert.equal(readCny(cny('0.000000'), null), undefined)
  assert.deepEqual(readCny(cny('3.256800'), 3256800), cny('3.256800'))
  assert.equal(readCny(cny('-0.000001'), -1), undefined)
  assert.deepEqual(readCny(cny('-0.000001'), -1, true), cny('-0.000001'))
  assert.equal(readCny(cny('-0.000000'), 0, true), undefined)
})

test('MP-CNY 元与旧协议账户逐项汇总，不精度截断，不从零推断实测', () => {
  const parsed = parseUsageSummary({
    ...summary,
    accounts: [
      account,
      {
        unit,
        id: 'two',
        limitAmountCny: cny('999999999999.999999'),
        reservedAmountCny: cny('0.000001'),
        settledAmountCny: null,
        reversedAmountCny: cny('0.000000'),
        availableAmountCny: null,
      },
      { ...account, id: 'three', unit: 'compute_ms' },
    ],
    counts: { ...summary.counts, accounts: 3 },
    ledgerEntries: [{ ...ledger, reservedDeltaCny: cny('-0.000001') }],
  })
  assert.ok(parsed)
  const [fees, compute] = budgetTotalsByUnit(parsed.accounts)
  assert.equal(fees?.limitAmount, 1000000000099999999n)
  assert.equal(fees?.reservedAmount, 5000001n)
  assert.equal(fees?.settledAmount, null)
  assert.equal(fees?.availableAmount, null)
  assert.equal(compute?.limitAmount, 100000000n)
  assert.equal(usageText(unit, parsed.ledgerEntries[0]!.reservedDelta), '-0.000001 元')
  assert.equal(usageText(unit, null), '待核对')
  assert.equal(usageText(unit, 0), '0.000000 元')
  assert.equal(usageText(unit, 1), '0.000001 元')
  assert.equal(usageText('total_tokens', 1), '1')
})

test('MP-CNY 取帧保留实测未知与零结算，图书拒绝双字段冲突', () => {
  const frame = {
    unit,
    reservationId: 'r',
    model: 'frame',
    status: 'reserved',
    estimatedAmountCny: cny('0.000001'),
    measuredQuantityCny: null,
    settledAmountCny: cny('0.000000'),
    reversedAmountCny: cny('0.000000'),
    releaseReason: null,
    executionId: null,
    usageId: null,
  }
  const row = parseReservation(frame)
  assert.ok(row)
  assert.equal(row.measuredQuantity, null)
  assert.equal(usageText(unit, row.settledAmount), '0.000000 元')
  assert.equal(usageText(unit, row.estimatedAmount), '0.000001 元')
  const term = { unit, estimateAmount: 3256800, estimateAmountCny: cny('3.000000') }
  assert.throws(
    () =>
      parseRuns(
        [{ id: 'r', mode: 'free', status: 'awaiting-confirmation', billing: { terms: [term] } }],
        '报价无效',
      ),
    /报价无效/u,
  )
})

test('MP-CNY 仅模型生成和调用回查可协商人民币响应', async (t) => {
  const seen: (string | null)[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    seen.push(new Headers(init.headers).get('X-Optisensus-Money'))
    return Response.json({})
  })
  const root = 'http://127.0.0.1/api/workbench/workspaces/w/workbenches/ic/'
  for (const [path, money] of [
    ['models/invocations/i', 'CNY'],
    ['projects/p/models/generate', 'CNY'],
    ['projects/p/models/generate/i', 'CNY'],
    ['models/invocations', 'USD'],
    ['models/invocations', ''],
    ['projects/p', 'CNY'],
  ] as const) {
    await proxyToBusinessApi(
      new Request(root + path, { headers: money ? { 'X-Optisensus-Money': money } : {} }),
      'workbench',
    )
  }
  assert.deepEqual(seen, ['CNY', 'CNY', 'CNY', null, null, null])
})

test('MP-CNY 旧工作室缺实测和冲正时保留未知，释放独立展示', () => {
  const reservation = {
    reservationId: 'r',
    model: 'frame',
    unit,
    status: 'released',
    estimatedAmount: 4,
    settledAmount: 0,
    releasedAmount: 4,
  }
  const parsed = parseStudioJob({
    status: 'ok',
    replayed: false,
    job: {
      jobId: 'frame',
      intentKey: 'a',
      status: 'running',
      progress: 20,
      createdAt: '2026-12-24T00:00:00.000Z',
      source: { versionId: 'v', authorizationState: 'active' },
      intentContext: {},
      error: null,
      budget: { reservations: [reservation] },
    },
  })
  const row = parsed?.job.reservations[0]
  assert.ok(row)
  assert.equal(row.measuredQuantity, null)
  assert.equal(row.reversedAmount, null)
  assert.equal(row.releasedAmount, 4)
  assert.equal(
    parseUsageSummary({ ...summary, accounts: [{ ...account, unit: 'compute_ms', reversedAmount: null }] }),
    undefined,
  )
})

test('MP-CNY 已标明币种未知的历史账本可读，不能当人民币累计', () => {
  const old = {
    ...account,
    feeCurrency: null,
    limitAmountCny: null,
    reservedAmountCny: null,
    settledAmountCny: null,
    reversedAmountCny: null,
    availableAmountCny: null,
  }
  const parsed = parseUsageSummary({ ...summary, accounts: [old] })
  assert.ok(parsed)
  assert.equal(parsed.accounts[0]?.limitAmount, null)
  assert.equal(budgetTotalsByUnit(parsed.accounts)[0]?.settledAmount, null)
  for (const bad of [{ limitAmountCny: cny('100.000000') }, { limitAmount: 0.5 }]) {
    assert.equal(parseUsageSummary({ ...summary, accounts: [{ ...old, ...bad }] }), undefined)
  }
})

test('MP-CNY 网关保留原数值同时声明币种未知时，任务仍可读，不能标成人民币', () => {
  const usage = { totalTokens: 3, providerFeeMicros: 80, providerFeeCny: null }
  assert.deepEqual(invocation(usage)?.usage, { totalTokens: 3, providerFeeCny: null })
})

test('MP-CNY 旧合计溢出时仍能读取账户，人民币、待核费用与词元分别累计', () => {
  const huge = { ...totals, limitAmount: null, availableAmount: null }
  const amounts = {
    reservedAmountCny: cny('0.000000'),
    settledAmountCny: cny('0.000000'),
    reversedAmountCny: cny('0.000000'),
  }
  const known = (id: string, amount: string) => ({
    id,
    unit,
    ...amounts,
    feeCurrency: 'CNY',
    limitAmountCny: cny(amount),
    availableAmountCny: cny(amount),
  })
  const accounts = [
    known('a', '9007199254.740991'),
    known('b', '0.000001'),
    {
      ...account,
      feeCurrency: null,
      limitAmountCny: null,
      availableAmountCny: null,
      reservedAmountCny: null,
      settledAmountCny: null,
      reversedAmountCny: null,
    },
    { ...account, id: 'tokens', unit: 'total_tokens', limitAmount: 50000 },
  ]
  const wire = { ...summary, accounts, totals: huge, counts: { ...summary.counts, accounts: 4 } }
  const parsed = parseUsageSummary(wire)
  assert.ok(parsed)
  assert.deepEqual(
    budgetTotalsByUnit(parsed.accounts).map((row) => row.limitAmount),
    [9007199254740992n, null, 50000n],
  )
  for (const limitAmount of [undefined, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(parseUsageSummary({ ...wire, totals: { ...huge, limitAmount } }), undefined)
    assert.equal(
      parseUsageSummary({ ...wire, accounts: [{ ...account, unit: 'total_tokens', limitAmount }] }),
      undefined,
    )
  }
})

test('MP-CNY 旧账户只有微元数时保留原数，不在页面认定人民币', () => {
  const row = parseUsageSummary(summary)?.accounts[0]
  assert.ok(row)
  assert.equal(row.limitAmount, 100000000)
  assert.equal(displayAccount(row).limitAmount, null)
  assert.equal(displayAccount(row).label, '供应商费用（币种待核对）')
  const confirmed = parseUsageSummary({ ...summary, accounts: [{ ...account, feeCurrency: 'CNY' }] })
    ?.accounts[0]
  assert.ok(confirmed)
  assert.equal(displayAccount(confirmed).limitAmount, 100000000)
})

test('MP-COST 文本用量独立于预算，分开估算、实扣与未知', () => {
  const data = {
    orders: 1,
    pending: 1,
    confirmed: 0,
    conflicts: 0,
    tokenReports: 1,
    totalTokens: '56',
    estimates: 1,
    calculatedCny: '0.000095',
    chargedCny: null,
    refundedCny: null,
  }
  const parse = (patch: Record<string, unknown>) =>
    parseUsageSummary({ ...summary, textUsage: { ...data, ...patch } })
  assert.deepEqual(parse({})?.textUsage, data)
  const exact = { ...data, pending: 0, confirmed: 1, chargedCny: '0.000000' }
  assert.deepEqual(parse(exact)?.textUsage, exact)
  const empty = { ...data, tokenReports: 0, totalTokens: null, estimates: 0, calculatedCny: null }
  assert.deepEqual(parse(empty)?.textUsage, empty)
  for (const bad of [
    { pending: -1 },
    { confirmed: 1 },
    { estimates: 2 },
    { totalTokens: '56.0' },
    { calculatedCny: null },
    { chargedCny: '0.000000' },
    { totalTokens: null },
    { tokenReports: 0 },
    { calculatedCny: '1e3' },
    { refundedCny: '0.000001' },
  ]) {
    assert.equal(parse(bad), undefined)
  }
})
