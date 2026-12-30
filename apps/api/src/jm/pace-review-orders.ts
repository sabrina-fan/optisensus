import { isDeepStrictEqual } from 'node:util'
import { AccessError } from '../access-policy.ts'
import { callTaskIdOf } from '../budgeted-call-reconcile.ts'
import type { ModelCapabilityView } from '../mp-005-views.ts'
import { policyFingerprintOf } from '../policy-fingerprint.ts'
import { JmError } from './errors.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { JM_SPEECH_ANALYSIS_PROFILE, paceIdempotencyKey } from './pace-calibration.ts'
import {
  paceLookupParameters,
  paceParameters,
  pacePolicyFingerprint,
  validatePaceParameters,
} from './pace-policy.ts'
import { modelAvailabilityError } from './transcription-policy.ts'
import type { JmPaceMeasurementRecord, JmTaskMediaRecord, JmTaskRecord } from './types.ts'

// 仅预留前明确拒绝可按未提交处理。超时、回执不全和查单失败均不能证明未受理。
const RESERVATION_REJECTIONS = new Set([
  'BUDGET_ACCOUNT_MISSING',
  'BUDGET_EXCEEDED',
  'PRICING_RULE_MISSING',
  'PRICING_RULE_CHANGED',
])

export function reservationDenied(error: unknown) {
  return error instanceof AccessError && RESERVATION_REJECTIONS.has(error.code)
}

// 中断时业务结果可能尚未写回。只认同一用户、项目和原请求键的预留，查单仍由网关核验。
export async function reservedAnalysis(
  deps: JmOperationDeps,
  context: JmProjectContext,
  idempotencyKey: string,
) {
  const { scope, userId } = context
  const id = callTaskIdOf({ scope, userId, taskKind: 'speech', operation: 'speech.analyze', idempotencyKey })
  const rows = await (await deps.budget()).listScopedReservations(id, scope)
  return rows.some((row) => row.userId === userId)
}

async function analysisCapability(
  deps: JmOperationDeps,
  context: JmProjectContext,
): Promise<ModelCapabilityView> {
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: 'speech.analyze' },
    deps.traceId,
  )
  const profile = profiles.find(
    (entry) => entry.profileKey === JM_SPEECH_ANALYSIS_PROFILE && entry.purpose === 'speech.analyze',
  )
  if (!profile) throw new JmError('JM_MODEL_NOT_FOUND', '语音分析模型不存在或尚未发布')
  return profile
}

function previousKey(measurements: JmPaceMeasurementRecord[], task: JmTaskRecord) {
  const latest = measurements[0]?.evidence
  const pending = latest?.taskVersion === task.version ? latest.pendingKey : null
  return typeof pending === 'string' ? pending : undefined
}

function paceRequestKey(
  context: JmProjectContext,
  task: JmTaskRecord,
  voice: JmTaskMediaRecord,
  measurements: JmPaceMeasurementRecord[],
  capability: ModelCapabilityView,
) {
  const unavailable = modelAvailabilityError(capability)
  const fingerprint = pacePolicyFingerprint({
    scope: { ...context.scope, userId: context.userId },
    voice,
    // 撤权时只用原授权状态重建候选查单键，绝不用于签发。
    capability: unavailable
      ? { ...capability, authorization: { ...capability.authorization, state: 'active', authorized: true } }
      : capability,
  })
  return paceIdempotencyKey(
    task.id,
    task.version,
    voice.sha256,
    measurements.filter((row) => !row.evidence?.pendingKey),
    fingerprint,
  )
}

async function existingPaceOrder(
  deps: JmOperationDeps,
  context: JmProjectContext,
  previous: string | undefined,
  order: string,
) {
  if (previous && previous !== order && (await reservedAnalysis(deps, context, previous))) return previous
  return (await reservedAnalysis(deps, context, order)) ? order : null
}

function recover(key: string, measurements: JmPaceMeasurementRecord[]) {
  const evidence = measurements.find((row) => row.evidence?.pendingKey === key)?.evidence
  const parameters = paceLookupParameters.find((candidate) =>
    isDeepStrictEqual(candidate, evidence?.parameters),
  )
  return { file: false as const, key, recover: true as const, parameters }
}

function fileOrder(
  context: JmProjectContext,
  task: JmTaskRecord,
  voice: JmTaskMediaRecord,
  measurements: JmPaceMeasurementRecord[],
) {
  const digest = policyFingerprintOf({
    context,
    taskId: task.id,
    round: task.roundKey,
    version: voice.platformVersionId,
    sha256: voice.sha256,
    byteSize: voice.byteSize,
  })
  const key = 'jm_pace_file_' + digest
  const previous = measurements.find((row) => row.evidence?.fileOrder === key)
  const pending = previous?.status !== 'succeeded' ? previous?.profileKey : undefined
  const profileKey = pending || process.env.OPTISENSUS_FILE_ASR_PROFILE?.trim()
  return profileKey ? { file: true as const, key, profileKey, previous } : null
}

// 计量单的身份由发起人、任务版本、原音频和上一次明确结束的测量决定。
// 发布配置可能在进程中断期间变化，不能用它决定是否产生第二笔预留。
export async function resolvePaceOrder(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  voice: JmTaskMediaRecord,
) {
  const measurements = (await deps.store.paceMeasurementsFor(task.id, context.scope)).filter(
    (row) => row.createdByUserId === context.userId,
  )
  const previous = previousKey(measurements, task)
  const fingerprint = policyFingerprintOf({ context, voiceVersion: voice.platformVersionId })
  const order = paceIdempotencyKey(
    task.id,
    task.version,
    voice.sha256,
    measurements.filter((row) => !row.evidence?.pendingKey),
    fingerprint,
  )
  const saved = await existingPaceOrder(deps, context, previous, order)
  if (saved) return recover(saved, measurements)

  const file = fileOrder(context, task, voice, measurements)
  if (file) return previous ? recover(previous, measurements) : file

  return legacyOrder(deps, context, task, voice, { measurements, previous, order })
}

async function legacyOrder(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  voice: JmTaskMediaRecord,
  history: { measurements: JmPaceMeasurementRecord[]; previous: string | undefined; order: string },
) {
  const { measurements, previous, order } = history
  const capability = await analysisCapability(deps, context)
  const unavailable = modelAvailabilityError(capability)
  const policyKey = paceRequestKey(context, task, voice, measurements, capability)
  if (previous && (unavailable || previous === policyKey || previous === order))
    return recover(previous, measurements)
  // 兼容旧版已按策略指纹预留的原单。无预留模式仍按模型与授权版本区分测量。
  if (await reservedAnalysis(deps, context, policyKey)) return recover(policyKey, measurements)
  if (unavailable) throw unavailable
  const parameters = paceParameters(capability)
  validatePaceParameters(capability, parameters)
  const mode = await (await deps.budget()).quoteBudgetMode(context.scope, context.userId, null)
  return {
    file: false as const,
    key: mode === 'unmetered' ? policyKey : order,
    recover: false as const,
    parameters,
  }
}
