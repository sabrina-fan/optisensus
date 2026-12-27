import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listCreationStyles, normalizeCreationRequest, resolveCreationPlan } from '../src/books/creation.ts'
import { parseCreationBatchBody } from '../src/books/creation-api.ts'
import type { CreationRunRecord, CreationResolveInput } from '../src/books/creation-types.ts'
import type { CreationContext } from '../src/book-creation-planner.ts'
import { runOf, scope } from './support/book-creation-batch-retry-fixture.mts'

const { planForRequest } = (await import(
  new URL('../dist/book-creation-planner.js', import.meta.url).href
)) as typeof import('../src/book-creation-planner.ts')
const { preplanBatch } = (await import(
  new URL('../dist/book-creation-batch-preplan.js', import.meta.url).href
)) as typeof import('../src/book-creation-batch-preplan.ts')

const native = listCreationStyles().filter((s) => s.library === '图书原生')
const ledger = native.find((s) => s.id === 'BOOK-LEDGER')!
const seeds = Array.from({ length: 128 }, (_, i) => 'sample-' + i)
function choose(mode: 'smart' | 'random', seedSource: string, options: Partial<CreationResolveInput> = {}) {
  const plan = resolveCreationPlan({
    request: normalizeCreationRequest({ mode }),
    styles: native,
    seedSource,
    ...options,
  })
  assert.equal(plan.ranking?.[0]?.styleId, plan.styleId)
  return plan.styleId
}

test('CY-012 四原生按成本主题智能选小票，随机保留全部候选', () => {
  for (const contextText of ['成本', '进货价与差价']) {
    for (const seed of seeds) assert.equal(choose('smart', seed, { contextText }), ledger.id)
  }
  assert.deepEqual(
    new Set(seeds.map((seed) => choose('random', seed, { contextText: '成本' }))),
    new Set(native.map((s) => s.id)),
  )
})

test('CY-012 智能在同等匹配时降低原生优先度，仍允许选中原生，随机不偏向来源', () => {
  const styles = [ledger, { ...ledger, id: 'OPUS-A', library: 'opus' }]
  const wins = (mode: 'smart' | 'random') =>
    seeds.filter((seed) => choose(mode, seed, { styles }) === ledger.id).length
  const smart = wins('smart')
  assert.ok(smart > 0 && smart < wins('random'))
})

test('CY-012 近四十条用过的款式排在未用款之后，过窗可复用', () => {
  for (const mode of ['smart', 'random'] as const) {
    const contextText = '成本 运费 利润 结算'
    const seed = 'sample-0'
    const winner = choose(mode, seed, { contextText })
    const older = Array.from({ length: 39 }, (_, i) => ({ styleId: 'old-' + i }))
    const history = [...older, { styleId: winner }]
    assert.notEqual(choose(mode, seed, { contextText, history }), winner)
    assert.equal(choose(mode, seed, { contextText, history: [{ styleId: 'new' }, ...history] }), winner)
  }
})

test('CY-012 随机避开连续复用的版式，旧款移出目录后仍按成片版式计数', () => {
  const seed = 'history-layout'
  const chosen = choose('random', seed)
  const layoutName = native.find((style) => style.id === chosen)!.layoutName
  const history = ['removed-1', 'removed-2'].map((styleId) => ({ styleId, layoutName }))
  assert.notEqual(choose('random', seed, { history }), chosen)
  const expired = Array.from({ length: 8 }, (_, index) => ({ styleId: 'other-' + index }))
  assert.equal(choose('random', seed, { history: [...expired, ...history] }), chosen)
})

test('CY-015 批内先分散版式再分散款式，指定风格按原顺序循环', () => {
  const peer = { ...ledger, id: 'OPUS-A', library: 'opus' }
  const styles = [...native, peer]
  for (const mode of ['smart', 'random'] as const) {
    const history = native.slice(1).map((s) => ({ styleId: s.id }))
    const options = { styles, contextText: '成本', history }
    assert.notEqual(choose(mode, 'sample-0', { ...options, batchUsed: [ledger.id] }), peer.id)
    assert.equal(choose(mode, 'sample-0', { ...options, batchUsed: native.map((s) => s.id) }), peer.id)
  }
  const styleIds = [peer.id, ledger.id]
  for (const batchIndex of [3, 1, 2, 4]) {
    const request = normalizeCreationRequest({ mode: 'pick', batchId: 'order', batchIndex, styleIds })
    assert.equal(
      resolveCreationPlan({ request, styles, seedSource: 'order' }).styleId,
      styleIds[(batchIndex - 1) % 2],
    )
  }
})

const draftId = '1111111111111111'
function context(
  runs: CreationRunRecord[],
  { revision = 1, shared = true, exported = false } = {},
): CreationContext {
  const exports = exported ? [{ id: 'film', revision: 1, creation: { runId: 'done', mode: 'random' } }] : []
  const draft = {
    id: draftId,
    revision,
    exports,
    title: '合成',
    script: revision === 1 ? '成本' : '改稿',
    tags: [],
    adaptation: '',
  }
  const row = {
    sourceKey: 'OPUS-3',
    title: '漫画',
    payload: { kind: 'style', library: 'opus', codexStyle: true },
  }
  return {
    bookId: '0123456789abcdef',
    scope,
    loaded: { state: { drafts: [draft] } },
    store: { listRuns: () => runs },
    runtime: {
      draftIndex: () => 0,
      bundles: { sharedCyStyles: () => (shared ? [row] : []) },
      gallery: { store: () => ({ listEntries: () => [] }) },
      templates: { store: () => ({ list: () => [] }) },
    },
  } as unknown as CreationContext
}

function completed(id: string, styleId: string, plan: Record<string, unknown> = {}) {
  return runOf({ id, status: 'completed', styleId, plan, batchId: null })
}

test('CY-012 一键兼容旧运行，过滤失败、空款与自由创作，近期同版式仅软降权', async () => {
  const request = normalizeCreationRequest({ mode: 'smart' })
  const plan = async (runs: CreationRunRecord[]) =>
    (await planForRequest(context(runs), draftId, request)).plan
  const clean = await plan([])
  assert.equal(clean.styleId, ledger.id)
  const legacy = completed('old', ledger.id, { layoutName: 12 })
  assert.deepEqual(
    await plan([
      { ...legacy, status: 'failed' },
      { ...legacy, mode: 'free' },
      { ...legacy, styleId: null },
      { ...legacy, styleId: '    ', plan: { layoutName: ledger.layoutName } },
    ]),
    clean,
  )
  assert.notEqual((await plan([legacy])).styleId, ledger.id)
  const other = completed('removed', 'removed', { layoutName: ledger.layoutName })
  const filler = Array.from({ length: 8 }, (_, i) => completed('old-' + i, 'unknown-' + i))
  const recent = await plan([other, ...filler])
  assert.equal(recent.styleId, ledger.id)
  assert.ok(recent.ranking![0]!.score < clean.ranking![0]!.score)
  assert.deepEqual(await plan([...filler, other]), clean)
})

test('CY-015 预排与已完成同批项只占批内次数，跨目录指定的版式仍参与避重', async () => {
  const body = parseCreationBatchBody({
    batchId: 'mixed',
    items: [
      { draftId, mode: 'pick', styleIds: ['STY-20'] },
      { draftId, mode: 'smart' },
    ],
  })
  const { items } = await preplanBatch(context([]), body)
  const first = items[0]!.plan
  const second = items[1]!.plan
  assert.equal(first.layoutName, ledger.layoutName)
  assert.notEqual(second.layoutName, first.layoutName)
  const request = body.items[1]!.request
  const stored = {
    ...completed('done', first.styleId, { layoutName: first.layoutName }),
    batchId: body.batchId,
  }
  const resumed = await planForRequest(context([stored]), draftId, request)
  assert.deepEqual(resumed.plan, second)
  const baseline = await planForRequest(context([]), draftId, request)
  const score = second.ranking!.find((s) => s.styleId === ledger.id)!.score
  assert.equal(baseline.plan.styleId, ledger.id)
  assert.equal(score, baseline.plan.ranking![0]!.score)
})

test('CY-012 同稿随机重放保持排名，换稿会避开刚用的款式', async () => {
  const request = normalizeCreationRequest({ mode: 'random' })
  const first = await planForRequest(context([]), draftId, request)
  const run = runOf({
    id: 'done',
    draftExportId: 'film',
    status: 'completed',
    kind: 'single',
    mode: 'random',
    batchId: null,
    batchIndex: null,
    draftId,
    styleId: first.plan.styleId,
    plan: { ...first.plan },
  })
  assert.ok(first.plan.styleId.startsWith('OPUS-'))
  const replay = await planForRequest(context([run], { exported: true }), draftId, request)
  assert.deepEqual(replay.plan, first.plan)
  const other = await planForRequest(context([{ ...run, draftId: '2222222222222222' }]), draftId, request)
  assert.notEqual(other.plan.styleId, first.plan.styleId)
  const priorBatch = await planForRequest(
    context([{ ...run, kind: 'batch', batchId: 'old-batch', batchIndex: 1 }], { exported: true }),
    draftId,
    request,
  )
  assert.notEqual(priorBatch.plan.styleId, first.plan.styleId)
  const changed = await planForRequest(context([run], { exported: true, revision: 2 }), draftId, request)
  assert.notEqual(changed.plan.styleId, first.plan.styleId)
  const lost = await planForRequest(context([run], { exported: true, shared: false }), draftId, request)
  assert.equal(lost.plan.ranking!.length, 34)
  assert.ok(!lost.plan.ranking!.some((x) => x.styleId === first.plan.styleId))
})
