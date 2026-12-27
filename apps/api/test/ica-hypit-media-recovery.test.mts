import { validateJobRequestV3 } from '../src/mp-003-contract.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import type { MediaOrder } from '../src/canvas-assistant/hypit-ledger.ts'
import type { RunInput } from '../src/canvas-assistant/hypit-runtime.ts'
import { runOutput, mediaSource, caller, context, syntheticLedger } from './support/ica-hypit-media.mts'
const order: MediaOrder = {
  ...mediaSource,
  action: 'cut',
  fingerprint: 'fingerprint',
  maxJobs: 1,
  maxPages: 1,
}
const ids = { executionId: 'exec', usageId: 'usage', assetVersionId: 'original' }
const file = { byteSize: 10, sha256: 'b'.repeat(64), contentType: 'video/mp4', width: 320, height: 180 }
const output = {
  ...file,
  format: 'mp4',
  sourceObjectVersions: ['original'],
  objectVersion: 'write',
  durationPts: 500,
  timeBaseNumerator: 1,
  timeBaseDenominator: 1000,
}
function fixture() {
  const { ledger, progress } = syntheticLedger(order)
  const submits: string[] = []
  let lookup = 'unknown'
  const found = { kind: 'found', execution: { ...ids, status: 'succeeded', output } }
  const media = {
    submitJob: async (request: { idempotencyKey: string; output: unknown }) => {
      assert.deepEqual(validateJobRequestV3(request), [])
      assert.equal(progress().jobs[0]?.key, request.idempotencyKey)
      assert.deepEqual(request.output, { format: 'mp4', startMs: 500, endMs: 1000 })
      submits.push(request.idempotencyKey)
      return { kind: 'ambiguous' }
    },
    lookupJob: async ({ idempotencyKey }: { idempotencyKey: string }) => {
      assert.equal(idempotencyKey, submits[0])
      return lookup === 'found'
        ? found
        : {
            kind: lookup,
            status: lookup === 'not-found' ? 404 : 204,
            mayAutoResubmit: lookup === 'authoritative-not-accepted',
          }
    },
    getUsageV3: async () => ({ kind: 'found', usage: { ...ids, state: 'settled', quantity: 1 } }),
  }
  const assets = assetGrants()
  const input = {
    order,
    plan: { action: 'cut', nodeId: 'n', maxJobs: 1, maxPages: 1, startMs: 500, endMs: 1000 },
    authorize: async () => {},
    ledger,
    runtime: {
      caller,
      context,
      media,
      assets,
    },
  } as unknown as RunInput
  return {
    input,
    submits,
    progress,
    resume: (kind: string) => {
      lookup = kind
      return runOutput(input)
    },
  }
}
test('受理回执丢失后仅同键查单，404 和未知不重发，按原单结算并隔离临时版本', async () => {
  const f = fixture()
  for (const kind of ['initial', 'unknown', 'not-found'])
    assert.equal((await f.resume(kind)).status, 'pending')
  const result = await f.resume('found')
  assert.equal(result.status, 'succeeded')
  assert.equal(f.submits.length, 1)
  assert.deepEqual(f.progress().jobs[0]?.usage, { state: 'settled', quantity: 1 })
  assert.equal(f.progress().pages[0]?.versionId, 'temporary')
  assert.doesNotMatch(JSON.stringify(result), /temporary|write|https:/u)
  assert.doesNotMatch(JSON.stringify(f.progress()), /https:/u)
})
test('仅权威未受理允许原键恢复，缺核价不得提交', async () => {
  const f = fixture()
  await f.resume('initial')
  await f.resume('authoritative-not-accepted')
  assert.equal(f.submits.length, 2)
  assert.equal(f.submits[1], f.submits[0])
  f.input.ledger.claim = async () => ({ kind: 'blocked' })
  await assert.rejects(f.resume('found'), { code: 'ASSISTANT_MEDIA_UNAVAILABLE' })
  assert.equal(f.submits.length, 2)
})

test('实耗缺失、错单、仍预留均待核，后续只读原执行 ID，失败仅凭 released/0 结算', async () => {
  const f = fixture()
  await f.resume('initial')
  const execution = { ...ids, status: 'succeeded', output }
  let usage: unknown
  Object.assign(f.input.runtime.media, {
    getExecutionV3: async (id: string) => {
      assert.equal(id, ids.executionId)
      return { kind: 'found', execution }
    },
    getUsageV3: async () => usage,
  })
  for (usage of [
    { kind: 'error' },
    { kind: 'found', usage: { ...ids, state: 'reserved', quantity: 1 } },
    { kind: 'found', usage: { ...ids, usageId: 'other', state: 'settled', quantity: 1 } },
  ]) {
    assert.equal((await f.resume('found')).status, 'pending')
    assert.equal(f.progress().jobs[0]?.usage, undefined)
    assert.equal(f.progress().jobs[0]?.executionId, ids.executionId)
    assert.equal(f.progress().pages.length, 0)
  }
  usage = { kind: 'found', usage: { ...ids, state: 'settled', quantity: 1 } }
  assert.equal((await f.resume('found')).status, 'succeeded')
  assert.equal(f.submits.length, 1)
  const rejected = fixture()
  await rejected.resume('initial')
  Object.assign(rejected.input.runtime.media, {
    lookupJob: async () => ({ kind: 'found', execution: { ...ids, status: 'failed' } }),
    getUsageV3: async () => ({ kind: 'found', usage: { ...ids, state: 'released', quantity: 0 } }),
  })
  assert.equal((await rejected.resume('found')).status, 'failed')
  assert.deepEqual(rejected.progress().jobs[0]?.usage, { state: 'released', quantity: 0 })
  assert.equal(rejected.progress().pages.length, 0)
})

test('授权在提交前撤回不发单，成功回执错写入目标不发布', async () => {
  const f = fixture()
  let checks = 0
  f.input.authorize = async () => {
    if (++checks === 2) throw new Error('revoked')
  }
  await assert.rejects(f.resume('initial'), /revoked/u)
  assert.equal(f.submits.length, 0)
  const g = fixture()
  await g.resume('initial')
  Object.assign(g.input.runtime.media, {
    lookupJob: async () => ({
      kind: 'found',
      execution: { ...ids, status: 'succeeded', output: { ...output, objectVersion: 'wrong' } },
    }),
  })
  assert.equal((await g.resume('found')).status, 'failed')
  assert.equal(g.progress().pages.length, 0)
  assert.equal(g.progress().jobs[0]?.usage?.quantity, 1)
})

function assetGrants() {
  const access = { url: 'https://invalid.test/temp', expiresAt: new Date(Date.now() + 60000).toISOString() }
  const assets = {
    issueReadGrant: async () => ({ ...access, method: 'GET', purpose: 'transfer', versionId: 'original' }),
    createWriteGrant: async (_: unknown, input: object) => ({
      ...access,
      ...input,
      writeId: 'write',
      method: 'PUT',
    }),
    completeWrite: async (_: unknown, id: string) => {
      assert.equal(id, 'write')
      return { version: { ...file, status: 'ready', versionId: 'temporary' } }
    },
  }
  return assets
}

test('配置预算须按原单核两项实测，缺失、估算、重复、错单、待核均不发布或重发', async () => {
  const f = fixture()
  const claim = f.input.ledger.claim.bind(f.input.ledger)
  f.input.ledger.claim = async (order) => ({
    ...(await claim(order)),
    requiredUnits: ['compute_ms', 'provider_fee_micros'],
  })
  const compute = { unit: 'compute_ms', measured: 31, estimated: null, unknownCount: 0 }
  const fee = { unit: 'provider_fee_micros', measured: 7, estimated: null, unknownCount: 0 }
  const detail = { ...ids, state: 'settled', quantity: 1, totals: [compute, fee] }
  let response: unknown
  Object.assign(f.input.runtime.media, {
    getExecutionV3: async () => ({ kind: 'found', execution: { ...ids, status: 'succeeded', output } }),
    getUsageDetail: async (id: string) => {
      assert.equal(id, ids.usageId)
      return response
    },
  })
  await f.resume('initial')
  for (const invalid of [
    null,
    { executionId: 'wrong' },
    { usageId: 'wrong' },
    { assetVersionId: 'wrong' },
    { state: 'reserved' },
    { quantity: 0 },
    { totals: [compute] },
    { totals: [compute, fee, fee] },
    { totals: [compute, { ...fee, unknownCount: 1 }] },
    { totals: [compute, { ...fee, measured: null, estimated: 13 }] },
    { totals: [compute, { ...fee, measured: 1.5 }] },
    { totals: [compute, { ...fee, measured: -1 }] },
    { totals: [compute, { ...fee, measured: Number.MAX_SAFE_INTEGER + 1 }] },
  ]) {
    response = invalid ? { kind: 'found', detail: { ...detail, ...invalid } } : { kind: 'error' }
    assert.equal((await f.resume('found')).status, 'pending')
    assert.equal(f.progress().jobs[0]?.usage, undefined)
    assert.equal(f.progress().pages.length, 0)
  }
  response = { kind: 'found', detail }
  assert.equal((await f.resume('found')).status, 'succeeded')
  assert.deepEqual(f.progress().jobs[0]?.usage, {
    state: 'settled',
    quantity: 1,
    measured: { compute_ms: 31, provider_fee_micros: 7 },
  })
  assert.equal(f.submits.length, 1)
})
