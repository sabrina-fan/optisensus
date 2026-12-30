import { randomUUID } from 'node:crypto'
import { AccessError } from '../access-policy.ts'
import { callTaskIdOf } from '../budgeted-call-reconcile.ts'
import { verifySpeechOrder } from '../budgeted-call-speech.ts'
import type { ModelCapabilityView } from '../mp-005-views.ts'
import type { SpeechTranscriptionView } from '../mp-006-views.ts'
import { policyFingerprintOf } from '../policy-fingerprint.ts'
import type { SpeechLookupInput } from '../speech-gateway.client.ts'
import { JmError } from './errors.ts'
import { issueTaskReadGrant } from './media.ops.ts'
import { normalizeModelParameters } from './model-params.ts'
import { requireAuthorizedLibrary } from './model.ops.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { JM_PACE_NORMALIZATION } from './pace-calibration.ts'
import { reservationDenied } from './pace-review-orders.ts'
import { transcribedPace } from './pace-words.ts'
import { parseModelParametersValue } from './task-policy.ts'
import { modelAvailabilityError } from './transcription-policy.ts'
import {
  JM_SPEECH_PURPOSE,
  type JmJsonObject,
  type JmPaceMeasurementRecord,
  type JmTaskMediaRecord,
  type JmTaskRecord,
} from './types.ts'

type FileInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  voice: JmTaskMediaRecord
  profileKey: string
  previous: JmPaceMeasurementRecord | undefined
  key: string
  waitMs: number
}

async function fileModel({ deps, context, profileKey, previous }: FileInput) {
  // 挂起单只读原合同。撤权、改档或环境切换不应转成新的签发。
  if (previous && previous.status !== 'succeeded') {
    const parameters = parseModelParametersValue(previous.evidence?.parameters)
    const policy = previous.evidence?.policy
    if (!parameters || typeof policy !== 'string') throw pendingError()
    return { model: { purpose: JM_SPEECH_PURPOSE, profileKey: previous.profileKey, parameters }, policy }
  }
  const active = await activeModel(deps, context, profileKey)
  if (previous && previous.evidence?.policy !== active.policy)
    throw new JmError('JM_MODEL_CONFIG_CHANGED', '原单转写档案已变化，语速待核，请先核对原单')
  return active
}

async function activeModel(deps: JmOperationDeps, context: JmProjectContext, profileKey: string) {
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_SPEECH_PURPOSE },
    deps.traceId,
  )
  const profile = profiles.find(
    (item) => item.profileKey === profileKey && item.purpose === JM_SPEECH_PURPOSE,
  )
  if (!profile) throw new JmError('JM_MODEL_NOT_FOUND', '指定的百炼转写档案不存在，请检查配置')
  const unavailable = modelAvailabilityError(profile)
  if (unavailable) throw unavailable
  if (profile.provider !== 'bailian' || !profile.capabilities.includes('audio.transcribe'))
    throw new JmError('JM_MODEL_UNAVAILABLE', '校速需要支持文件转写的百炼档案')
  return boundModel(profile)
}

function boundModel(profile: ModelCapabilityView) {
  const { parameters: fields, profileKey } = profile
  const raw: JmJsonObject = {}
  for (const [name, field] of Object.entries(fields)) {
    const value = field.default
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      raw[name] = value
    else if (field.required && ['language', 'languageHints', 'language_hints'].includes(name))
      raw[name] = 'zh'
  }
  const parsed = normalizeModelParameters(fields, raw)
  if (!parsed.ok) throw new JmError('JM_MODEL_PARAMETERS_INVALID', parsed.message, 'invalid_jm_input')
  const model = { purpose: JM_SPEECH_PURPOSE, profileKey, parameters: parsed.value }
  const policy = policyFingerprintOf({
    model,
    modelId: profile.modelId,
    configVersion: profile.configVersion,
  })
  return { model, policy }
}

function pendingError() {
  return new JmError('JM_PACE_MEASURE_FAILED', '原转写单待核，请稍后查回，当前语速已保留')
}

async function readOrSubmit(input: FileInput, request: SpeechLookupInput) {
  const { deps, context, task, voice, previous } = input
  const caller = callerOf(context)
  // 即使进程在提交后、写回测量前退出，也先按稳定键找回原单。
  try {
    return await deps.speech.lookupTranscription(caller, request, deps.traceId)
  } catch (error) {
    if (previous || !(error instanceof AccessError && error.code === 'SPEECH_NOT_FOUND')) throw error
  }
  const id = callTaskIdOf({
    ...context,
    taskKind: 'speech',
    operation: JM_SPEECH_PURPOSE,
    idempotencyKey: input.key,
  })
  if ((await (await deps.budget()).listScopedReservations(id, context.scope)).length) throw pendingError()
  const grant = await issueTaskReadGrant(deps, context, task.id, 'voice', 'transfer')
  if (grant.versionId !== voice.platformVersionId)
    throw new JmError('JM_TASK_CONFLICT', '音色已更换，请刷新后再测量')
  const readGrant = { ...request.source.readGrant, url: grant.url, expiresAt: grant.expiresAt }
  return deps.speech.submitTranscription(caller, { ...request, source: { readGrant } }, deps.traceId)
}

async function readResult(input: FileInput, request: SpeechLookupInput) {
  const { deps, context, previous } = input
  let result = await readOrSubmit(input, request)
  const id = previous?.analysisId ?? result.transcriptionId
  const deadline = Date.now() + input.waitMs
  for (;;) {
    verifySpeechOrder([], result, id, request)
    if (result.status === 'succeeded') return result
    if (result.status === 'failed' || result.status === 'cancelled')
      throw new JmError('JM_PACE_MEASURE_FAILED', '原转写单未完成，语速待核，请检查音色样本')
    if (Date.now() >= deadline) throw pendingError()
    await new Promise((resolve) => setTimeout(resolve, 100))
    result = await deps.speech.getTranscription(callerOf(context), id, deps.traceId, request)
  }
}

const inFlight = new Map<string, Promise<SpeechTranscriptionView>>()

function singleOrder(input: FileInput, request: SpeechLookupInput) {
  const current = inFlight.get(input.key)
  if (current) return current
  const running = readResult(input, request).finally(() => inFlight.delete(input.key))
  inFlight.set(input.key, running)
  return running
}

async function recordIssue(input: FileInput, evidence: JmJsonObject, id: string | null, error: JmError) {
  const { deps, context, task, previous } = input
  if (
    previous?.errorCode === error.code &&
    previous.analysisId === id &&
    previous.errorMessage === error.message
  )
    return
  await deps.store.createPaceMeasurement({
    id: 'jmpm_' + randomUUID(),
    taskId: task.id,
    scope: context.scope,
    analysisId: id,
    status: error.code === 'JM_PACE_MEASURE_FAILED' ? 'failed' : 'rejected',
    profileKey: input.previous?.profileKey ?? input.profileKey,
    speed: null,
    spokenCharacters: null,
    effectiveMs: null,
    errorCode: error.code,
    errorMessage: error.message,
    evidence,
    createdByUserId: context.userId,
    now: deps.now(),
  })
}

function cachedResult(task: JmTaskRecord, previous: JmPaceMeasurementRecord | undefined) {
  if (!previous || previous.status !== 'succeeded') return null
  if (
    previous.analysisId &&
    previous.effectiveMs &&
    task.paceProfile?.analysis_id === previous.analysisId &&
    task.paceAnalysis?.analysis_id === previous.analysisId
  ) {
    return {
      profile: task.paceProfile,
      analysis: task.paceAnalysis,
      effectiveMs: previous.effectiveMs,
      previous,
    }
  }
  return null
}

export async function measureFilePace(input: FileInput) {
  const { deps, context, task, voice, previous, key } = input
  await requireAuthorizedLibrary(deps, context, task)
  if (task.libraryId !== voice.sourceLibraryId)
    throw new JmError('JM_MATERIAL_UNAVAILABLE', '请重新套用授权音色')
  const { model, policy } = await fileModel(input)
  const order = { fileOrder: key, policy, parameters: model.parameters }
  const cached = cachedResult(task, previous)
  if (cached) return { ...cached, order }
  const request = {
    idempotencyKey: key,
    normalization: JM_PACE_NORMALIZATION,
    model,
    source: {
      readGrant: { objectVersion: voice.platformVersionId, sha256: voice.sha256, byteSize: voice.byteSize },
    },
  }
  let id = previous?.analysisId ?? null
  try {
    const result = await singleOrder(input, request)
    verifySpeechOrder([], result, id ?? undefined, request)
    id = result.transcriptionId
    return { ...transcribedPace(result), order }
  } catch (error) {
    if (reservationDenied(error))
      throw new JmError('JM_PACE_MEASURE_FAILED', '转写预留被拒，请检查额度与计价配置后重试')
    const failure = error instanceof JmError ? error : pendingError()
    await recordIssue(input, order, id, failure)
    throw failure
  }
}
