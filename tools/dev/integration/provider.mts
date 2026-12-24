import { FULL_SERVICE_SCOPE, signActorToken } from './identity-token.mts'
import { bearer, errorCodeOf, requestJson } from './platform-http.mts'
import type { RuntimeManifest, RuntimeSecrets } from './runtime-files.mts'
import { IntegrationError, isRecord, type JsonRecord } from './safety.mts'
import { sha256Hex, syntheticPng } from './storage-verify.mts'

const PROVIDER_NAME = 'synthetic-provider'
const RECEIPT_METERS = [
  { unit: 'provider_fee_micros', source: 'measured', quantity: 360 },
  { unit: 'compute_ms', source: 'measured', quantity: 1200 },
] as const
const OUTPUT_MARKER = 'base008-output!!'

export type SimulateProviderInput = {
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
  platformBaseUrl: string
  runId: string
  executionId: string
  ownerNamespace: string
  actorId: string
  sourceObjectVersion: string
  width?: number
  height?: number
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new IntegrationError('PROVIDER_SIMULATION_FAILED', `${label} 响应不是对象`)
  return value
}

function expectStatus(label: string, status: number, expected: number, json: unknown): void {
  if (status !== expected) {
    const code = errorCodeOf(json) ?? 'UNKNOWN'
    throw new IntegrationError(
      'PROVIDER_SIMULATION_FAILED',
      `${label} 预期状态 ${expected}，实际 ${status}（${code}）`,
    )
  }
}

function workerToken(input: SimulateProviderInput): string {
  return signActorToken({
    manifest: input.manifest,
    runtimeSecrets: input.runtimeSecrets,
    actor: 'primary',
    ownerNamespace: input.ownerNamespace,
    actorId: input.actorId,
    scope: FULL_SERVICE_SCOPE,
  }).token
}

async function postWorker(
  input: SimulateProviderInput,
  path: string,
  bodyJson: unknown,
  label: string,
): Promise<Record<string, unknown>> {
  const response = await requestJson(`${input.platformBaseUrl}${path}`, {
    method: 'POST',
    headers: bearer(workerToken(input)),
    bodyJson,
  })
  expectStatus(label, response.status, 200, response.json)
  return asRecord(response.json, label)
}

function receiptBody(input: SimulateProviderInput, attemptId: string) {
  return {
    attemptId,
    provider: PROVIDER_NAME,
    providerRequestId: `provider-${input.runId}-${input.executionId}`,
    receiptKey: `receipt-${input.runId}-1`,
    sequence: 0,
    outcome: 'succeeded',
    meters: RECEIPT_METERS,
  }
}

async function recordReceipt(
  input: SimulateProviderInput,
  attemptId: string,
): Promise<{ duplicate: boolean; duplicateReplay: boolean }> {
  const path = `/v2/executions/${input.executionId}/usage-receipts`
  const body = receiptBody(input, attemptId)
  const first = await postWorker(input, path, body, '记录模拟用量回执')
  const replay = await postWorker(input, path, body, '重放模拟用量回执')
  if (first.duplicate !== false || replay.duplicate !== true) {
    throw new IntegrationError('PROVIDER_SIMULATION_FAILED', '模拟用量回执幂等行为不符')
  }
  return { duplicate: true, duplicateReplay: true }
}

async function completeJob(
  input: SimulateProviderInput,
  claim: Record<string, unknown>,
): Promise<{
  progress: Record<string, unknown>
  receipt: { duplicate: boolean; duplicateReplay: boolean }
  completed: Record<string, unknown>
}> {
  const attemptId = claim.attemptId
  const fencingToken = claim.fencingToken
  if (typeof attemptId !== 'string' || typeof fencingToken !== 'number') {
    throw new IntegrationError('PROVIDER_SIMULATION_FAILED', '认领响应缺少 attemptId 或 fencingToken')
  }
  const progress = await postWorker(
    input,
    `/v2/executions/${input.executionId}/progress`,
    { attemptId, fencingToken, progress: 50 },
    '模拟供应商上报进度',
  )
  const receipt = await recordReceipt(input, attemptId)
  const outputPng = syntheticPng(OUTPUT_MARKER)
  const objectVersion = `out_${input.runId}_${input.executionId.slice(-6)}`
  const completed = await postWorker(
    input,
    `/v2/executions/${input.executionId}/complete`,
    {
      attemptId,
      fencingToken,
      output: {
        byteSize: outputPng.length,
        sha256: sha256Hex(outputPng),
        contentType: 'image/png',
        actual: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 1 },
        sourceObjectVersion: input.sourceObjectVersion,
        objectVersion,
        width: input.width ?? 1280,
        height: input.height ?? 720,
      },
    },
    '模拟供应商完成任务',
  )
  if (completed.status !== 'succeeded' || completed.progress !== 100) {
    throw new IntegrationError('PROVIDER_SIMULATION_FAILED', '模拟供应商完成后执行状态异常')
  }
  return { progress, receipt, completed }
}

function providerResult(input: {
  executionId: string
  claim: Record<string, unknown>
  progress: Record<string, unknown>
  receipt: { duplicate: boolean; duplicateReplay: boolean }
  completed: Record<string, unknown>
}): JsonRecord {
  const { claim, progress, receipt, completed } = input
  const usageId = completed.usageId
  const output = asRecord(completed.output, '完成输出')
  return {
    executionId: input.executionId,
    status: completed.status,
    progress: completed.progress,
    usageId: typeof usageId === 'string' ? usageId : null,
    attemptStatus: typeof claim.status === 'string' ? claim.status : null,
    progressStatus: typeof progress.status === 'string' ? progress.status : null,
    receipt,
    output: {
      byteSize: output.byteSize,
      sha256: output.sha256,
      contentType: output.contentType,
      objectVersion: output.objectVersion,
      sourceObjectVersion: output.sourceObjectVersion,
      width: output.width,
      height: output.height,
    },
  }
}

export async function simulateSyntheticProvider(input: SimulateProviderInput) {
  const claim = await postWorker(
    input,
    `/v2/executions/${input.executionId}/claim`,
    { leaseOwner: `synthetic-provider-${input.runId}`, leaseTtlMs: 30_000 },
    '模拟供应商认领执行',
  )
  const { progress, receipt, completed } = await completeJob(input, claim)
  return providerResult({ executionId: input.executionId, claim, progress, receipt, completed })
}
