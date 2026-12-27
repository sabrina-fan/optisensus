import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  SimHttpError,
  type SimInvocation,
  type SimRequestRecord,
  type SimulatorState,
  type SimUsageOverride,
} from './mp-005-simulator-types.mts'
import { assertIdentityHeaders, authenticateAny } from './mp-005-simulator-auth.mts'
import { sendJson } from './mp-005-simulator-http.mts'

type SimUnifiedUsageRecord = {
  readonly usageId: string
  readonly ownerNamespace: string
  readonly subjectKind: 'model_invocation' | 'speech_transcription' | 'speech_analysis' | 'speech_synthesis'
  readonly subjectId: string
  readonly executionId: string | null
  readonly assetVersionId: string | null
  readonly state: 'reserved' | 'settled' | 'released' | 'unknown'
  readonly quantity: number
  readonly totals: readonly SimUsageTotal[]
  readonly receipts: readonly SimUsageReceipt[]
}

type SimUsageTotal = {
  readonly unit: string
  readonly measured: number | null
  readonly estimated: number | null
  readonly unknownCount: number
}

type SimUsageReceipt = {
  readonly receiptId: string
  readonly executionId: string | null
  readonly usageId: string
  readonly attemptId: string | null
  readonly provider: string
  readonly providerRequestId: string | null
  readonly receiptKey: string
  readonly sequence: number
  readonly outcome: string
  readonly contentDigest: string
  readonly receivedAt: string
  readonly meters: readonly {
    readonly unit: string
    readonly source: string
    readonly quantity: number | null
  }[]
}

function total(unit: string, measured: number | null, unknown = false): SimUsageTotal {
  return unknown
    ? { unit, measured: null, estimated: null, unknownCount: 1 }
    : { unit, measured, estimated: null, unknownCount: 0 }
}

type ReceiptSeed = {
  readonly outcome?: string
  readonly receiptKey?: string
  readonly usageId: string
  readonly executionId: string | null
  readonly provider: string
  readonly providerRequestId: string | null
  readonly now: string
  readonly totals: readonly SimUsageTotal[]
}

function receiptOf(input: ReceiptSeed): SimUsageReceipt {
  return {
    receiptId: `urcpt_${input.usageId}`,
    executionId: input.executionId,
    usageId: input.usageId,
    attemptId: null,
    provider: input.provider,
    providerRequestId: input.providerRequestId,
    receiptKey: input.receiptKey ?? `${input.usageId}|0`,
    sequence: 0,
    outcome: input.outcome ?? 'succeeded',
    contentDigest: 'a'.repeat(64),
    receivedAt: input.now,
    meters: input.totals.map((entry) => ({
      unit: entry.unit,
      source: entry.measured === null ? 'unknown' : 'measured',
      quantity: entry.measured,
    })),
  }
}

function modelUsageStateOf(invocation: SimInvocation): SimUnifiedUsageRecord['state'] {
  if (invocation.status === 'pending' || invocation.status === 'running') return 'reserved'
  return invocation.usage?.providerFeeMicros === undefined ? 'unknown' : 'settled'
}

function modelTotalsOf(invocation: SimInvocation): SimUsageTotal[] {
  const { usage } = invocation
  const fee = usage?.providerFeeMicros
  const totals = [total('provider_fee_micros', fee ?? null, fee === undefined)]
  if (usage === null) return totals
  if (invocation.generation === undefined) totals.push(total('compute_ms', 17))
  return [
    ...totals,
    total('input_tokens', usage.inputTokens),
    total('output_tokens', usage.outputTokens),
    total('total_tokens', usage.totalTokens),
  ]
}

function modelUsageOf(state: SimulatorState, usageId: string): SimUnifiedUsageRecord | undefined {
  const invocation = state.invocations.get(usageId.slice('usage_'.length))
  if (invocation === undefined || invocation.usageId !== usageId) return undefined
  const usageState = modelUsageStateOf(invocation)
  const totals = usageState === 'reserved' ? [] : modelTotalsOf(invocation)
  const { status } = invocation
  return {
    usageId,
    ownerNamespace: invocation.ownerNamespace,
    subjectKind: 'model_invocation',
    subjectId: invocation.id,
    executionId: null,
    assetVersionId: null,
    state: usageState,
    quantity: usageState === 'settled' ? 1 : 0,
    totals,
    receipts:
      usageState === 'reserved'
        ? []
        : [
            receiptOf({
              usageId,
              executionId: null,
              provider: invocation.provider,
              providerRequestId: invocation.providerRequestId ?? invocation.id,
              receiptKey: `model:${invocation.id}`,
              outcome: status === 'succeeded' || status === 'cancelled' ? status : 'failed',
              now: invocation.updatedAt,
              totals,
            }),
          ],
  }
}

function speechUsageOf(state: SimulatorState, usageId: string): SimUnifiedUsageRecord | undefined {
  const id = usageId.slice('usage_'.length)
  const transcription = state.speech.records.get(id)
  if (transcription !== undefined) {
    return speechRecordOf({
      usageId,
      ownerNamespace: transcription.ownerNamespace,
      subjectKind: 'speech_transcription',
      subjectId: transcription.id,
      status: transcription.status,
      updatedAt: transcription.updatedAt,
      provider: 'synthetic-speech',
      executionId: 'run_sim_0001',
      assetVersionId: 'av_sim_0001',
      fee: 120,
      compute: 300,
      extra: [total('characters', 12), total('audio_ms', transcription.scenario?.durationPts ?? 8400)],
    })
  }
  const analysis = state.speech.analyses.get(id)
  if (analysis !== undefined) {
    const durationMs = analysis.scenario?.durationMs ?? 96000
    return speechRecordOf({
      usageId,
      ownerNamespace: analysis.ownerNamespace,
      subjectKind: 'speech_analysis',
      subjectId: analysis.id,
      status: analysis.status,
      updatedAt: analysis.updatedAt,
      provider: 'synthetic-speech',
      executionId: 'run_sim_0001',
      assetVersionId: 'av_sim_0001',
      fee: 500,
      compute: 260,
      extra: [total('audio_ms', durationMs)],
    })
  }
  const synthesis = state.speech.syntheses.get(id)
  if (synthesis !== undefined && !synthesis.error) {
    return speechRecordOf({
      usageId,
      ownerNamespace: synthesis.ownerNamespace,
      subjectKind: 'speech_synthesis',
      subjectId: synthesis.id,
      status: synthesis.status,
      updatedAt: synthesis.updatedAt,
      provider: 'synthetic-speech',
      executionId: null,
      assetVersionId: 'av_sim_synthesis_0001',
      fee: 80,
      compute: 120,
      extra: [total('characters', synthesis.characters), total('audio_ms', 28800)],
    })
  }
  return undefined
}

type SpeechUsageSeed = {
  readonly usageId: string
  readonly ownerNamespace: string
  readonly subjectKind: SimUnifiedUsageRecord['subjectKind']
  readonly subjectId: string
  readonly status: string
  readonly updatedAt: string
  readonly provider: string
  readonly executionId: string | null
  readonly assetVersionId: string | null
  readonly fee: number
  readonly compute: number
  readonly extra: readonly SimUsageTotal[]
}

function speechRecordOf(seed: SpeechUsageSeed): SimUnifiedUsageRecord {
  const state =
    seed.status === 'succeeded'
      ? 'settled'
      : seed.status === 'failed' || seed.status === 'cancelled'
        ? 'released'
        : 'reserved'
  const released = state === 'released'
  const totals = [
    total('provider_fee_micros', released ? 0 : seed.fee),
    total('compute_ms', released ? 0 : seed.compute),
    ...seed.extra.map((entry) => (released ? total(entry.unit, 0) : entry)),
  ]
  return {
    usageId: seed.usageId,
    ownerNamespace: seed.ownerNamespace,
    subjectKind: seed.subjectKind,
    subjectId: seed.subjectId,
    executionId: seed.executionId,
    assetVersionId: seed.assetVersionId,
    state,
    quantity: 1,
    totals,
    receipts:
      state === 'settled'
        ? [
            receiptOf({
              usageId: seed.usageId,
              executionId: seed.executionId,
              provider: seed.provider,
              providerRequestId: seed.executionId,
              now: seed.updatedAt,
              totals,
            }),
          ]
        : [],
  }
}

function overrideOf(state: SimulatorState, usageId: string): SimUsageOverride | undefined {
  const existing = state.usageOverrides.get(usageId)
  if (existing !== undefined) return existing
  const next = state.nextUsageOverride
  if (next === undefined) return undefined
  state.nextUsageOverride = undefined
  state.usageOverrides.set(usageId, next)
  return next
}

function overrideTotals(base: readonly SimUsageTotal[], feeUnknown: boolean): readonly SimUsageTotal[] {
  if (!feeUnknown) return base
  return base.map((entry) =>
    entry.unit === 'provider_fee_micros' ? total('provider_fee_micros', null, true) : entry,
  )
}

function overrideReceipts(
  base: SimUnifiedUsageRecord,
  effectiveState: SimUnifiedUsageRecord['state'],
  feeUnknown: boolean,
  totals: readonly SimUsageTotal[],
  usageId: string,
): readonly SimUsageReceipt[] {
  if (
    effectiveState !== 'settled' &&
    !(base.subjectKind === 'model_invocation' && effectiveState === 'unknown')
  )
    return []
  if (base.receipts.length === 0) {
    return [
      receiptOf({
        usageId,
        executionId: base.executionId,
        provider: 'synthetic',
        providerRequestId: null,
        now: new Date().toISOString(),
        totals,
      }),
    ]
  }
  return base.receipts.map((receipt) => ({
    ...receipt,
    usageId,
    meters: receipt.meters.map((meter) =>
      feeUnknown && meter.unit === 'provider_fee_micros'
        ? { unit: 'provider_fee_micros', source: 'unknown', quantity: null }
        : meter,
    ),
  }))
}

function overrideBilling(base: SimUnifiedUsageRecord, override: SimUsageOverride) {
  const model = base.subjectKind === 'model_invocation'
  const feeUnknown = override.feeUnknown ?? (model && override.state === 'unknown')
  const state = override.state ?? (model && feeUnknown ? 'unknown' : base.state)
  const totals = model && state === 'released' ? [] : overrideTotals(base.totals, feeUnknown)
  const quantity = model && state !== 'settled' ? 0 : base.quantity
  return { state, totals, quantity, feeUnknown }
}

function applyOverride(base: SimUnifiedUsageRecord, override: SimUsageOverride): SimUnifiedUsageRecord {
  const { state, totals, quantity, feeUnknown } = overrideBilling(base, override)
  const usageId = override.usageId ?? base.usageId
  return {
    ...base,
    usageId,
    state,
    executionId: override.executionId === undefined ? base.executionId : override.executionId,
    assetVersionId: override.assetVersionId === undefined ? base.assetVersionId : override.assetVersionId,
    quantity: override.quantity ?? quantity,
    totals,
    receipts: overrideReceipts(base, state, feeUnknown, totals, usageId),
  }
}

function lookupUsage(state: SimulatorState, usageId: string): SimUnifiedUsageRecord | undefined {
  const base = modelUsageOf(state, usageId) ?? speechUsageOf(state, usageId)
  if (base === undefined) return undefined
  const override = overrideOf(state, usageId)
  return override === undefined ? base : applyOverride(base, override)
}

function summaryOf(record: SimUnifiedUsageRecord): Record<string, unknown> {
  return {
    usageId: record.usageId,
    subjectKind: record.subjectKind,
    subjectId: record.subjectId,
    executionId: record.executionId,
    assetVersionId: record.assetVersionId,
    state: record.state,
    quantity: record.quantity,
  }
}

type UsageRequestPath = {
  readonly usageId: string
  readonly detail: boolean
  readonly parts: readonly string[]
}

function usageRequestPath(url: URL): UsageRequestPath | null {
  const parts = url.pathname.split('/').filter((part) => part.length > 0)
  if (parts.length < 3 || parts[0] !== 'v1' || parts[1] !== 'usage') return null
  return { usageId: decodeURIComponent(parts[2] ?? ''), detail: parts.length === 4, parts }
}

function assertUsageMethod(method: string | undefined, path: UsageRequestPath): void {
  const view = path.parts.length === 3 || (path.detail && path.parts[3] === 'detail')
  if (method !== 'GET' || !view) throw new SimHttpError(404, 'NOT_FOUND')
}

function authorizeUsageRequest(request: IncomingMessage, state: SimulatorState, record: SimRequestRecord) {
  const claims = authenticateAny(request, state, ['model.read', 'speech.read'])
  record.claims = claims
  assertIdentityHeaders(request, claims)
  return claims
}

function maybeFailUsageDetail(state: SimulatorState, detail: boolean): void {
  if (!detail || state.usageDetailFailures.length === 0) return
  const failure = state.usageDetailFailures.shift()
  if (failure !== undefined) throw new SimHttpError(failure.status, failure.code)
}

// 与中台账本契约一致，未参与本次用量的单位仍有空汇总，但不生成虚构的计量回执。
function completeTotals(totals: readonly SimUsageTotal[]) {
  const units = [
    'provider_fee_micros',
    'compute_ms',
    'input_tokens',
    'output_tokens',
    'total_tokens',
    'characters',
    'audio_ms',
  ]
  return units.map((unit) => totals.find((item) => item.unit === unit) ?? total(unit, null))
}

function sendUsageResponse(response: ServerResponse, usage: SimUnifiedUsageRecord, detail: boolean): void {
  if (!detail) {
    sendJson(response, 200, summaryOf(usage))
    return
  }
  sendJson(response, 200, {
    ...summaryOf(usage),
    receipts: usage.receipts,
    totals: completeTotals(usage.totals),
  })
}

export function handleUsageSimulatorRequest(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  record: SimRequestRecord,
): boolean {
  const path = usageRequestPath(url)
  if (path === null) return false
  assertUsageMethod(request.method, path)
  const claims = authorizeUsageRequest(request, state, record)
  maybeFailUsageDetail(state, path.detail)
  const usage = lookupUsage(state, path.usageId)
  if (usage === undefined) throw new SimHttpError(404, 'USAGE_NOT_FOUND')
  if (usage.ownerNamespace !== claims.ownerNamespace) throw new SimHttpError(403, 'USAGE_ACCESS_DENIED')
  const hold = state.heldModelDetail
  if (
    path.detail &&
    usage.subjectKind === 'model_invocation' &&
    hold?.ownerNamespace === usage.ownerNamespace
  ) {
    hold.usageId ??= path.usageId
    if (hold.usageId === path.usageId) throw new SimHttpError(503, 'USAGE_DETAIL_UNAVAILABLE')
  }
  sendUsageResponse(response, usage, path.detail)
  return true
}
