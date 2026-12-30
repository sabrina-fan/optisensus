import { forPlanning, type PlanningTask } from './benchmark-duration.js'
import { randomUUID } from 'node:crypto'
import { AccessError } from '../access-policy.ts'
import type { SpeechAnalysisView } from '../mp-006-analysis-views.ts'
import type { SpeechAnalysisLookupInput } from '../speech-gateway.client.ts'
import type { JmCalibrateTaskStoreInput, JmUpdateTaskStoreInput } from '../jm-store-types.ts'
import { JmError, JmStoreConflictError, storeConflictAsJmError } from './errors.ts'
import { issueTaskReadGrant } from './media.ops.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import {
  buildPaceProfile,
  buildPaceSnapshot,
  JM_PACE_ANALYSIS,
  JM_PACE_NORMALIZATION,
  JM_SPEECH_ANALYSIS_PROFILE,
} from './pace-calibration.ts'
import { measureFilePace } from './pace-file-asr.ts'
import { paceLookupParameters } from './pace-policy.ts'
import { reservationDenied, resolvePaceOrder } from './pace-review-orders.ts'
import { carryPromptOverrides, refreshSegmentPrompts } from './prompt-edits.ts'
import { planTaskSegments } from './segmentation.ops.ts'
import type {
  JmJsonObject,
  JmPaceAnalysis,
  JmPaceMeasurementRecord,
  JmPaceMeasurementStatus,
  JmPaceProfile,
  JmSegment,
  JmTaskMediaRecord,
  JmTaskRecord,
  JmTiming,
} from './types.ts'

const DEFAULT_WAIT_MS = 15_000
const POLL_INTERVAL_MS = 100
const TERMINAL = new Set(['succeeded', 'failed', 'cancelled'])

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function speechAnalysisInput(
  idempotencyKey: string,
  voice: JmTaskMediaRecord,
  parameters: JmJsonObject,
): SpeechAnalysisLookupInput {
  return {
    idempotencyKey,
    source: {
      readGrant: {
        sha256: voice.sha256,
        byteSize: voice.byteSize,
        objectVersion: voice.platformVersionId,
      },
    },
    normalization: JM_PACE_NORMALIZATION,
    model: {
      purpose: 'speech.analyze',
      profileKey: JM_SPEECH_ANALYSIS_PROFILE,
      parameters,
    },
    analysis: JM_PACE_ANALYSIS,
  }
}

// 原单可能跨发布或撤权。只在查单明确返回参数冲突时核对其他历史格式，
// 始终使用原键与同一音色，绝不补交或签发新授权。
async function lookupPace(
  deps: JmOperationDeps,
  context: JmProjectContext,
  voice: JmTaskMediaRecord,
  order: { key: string; parameters: JmJsonObject | undefined },
) {
  const { key } = order
  for (const parameters of order.parameters ? [order.parameters] : paceLookupParameters) {
    const request = speechAnalysisInput(key, voice, parameters)
    try {
      const submitted = await deps.speech.lookupAnalysis(callerOf(context), request, deps.traceId)
      return { request, submitted, parameters }
    } catch (error) {
      if (!(error instanceof AccessError && error.code === 'SPEECH_IDEMPOTENCY_CONFLICT')) throw error
    }
  }
  throw new JmError('JM_PACE_MEASURE_FAILED', '原单与校速参数不一致，请核对原单')
}

function waitMs(): number {
  const raw = Number(process.env.OPTISENSUS_JM_PACE_WAIT_MS ?? DEFAULT_WAIT_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_WAIT_MS
}

async function waitForAnalysis(
  deps: JmOperationDeps,
  context: JmProjectContext,
  submitted: SpeechAnalysisView,
  expected: SpeechAnalysisLookupInput,
): Promise<SpeechAnalysisView> {
  const caller = callerOf(context)
  let view = submitted
  const attempts = Math.max(1, Math.ceil(waitMs() / POLL_INTERVAL_MS))
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (TERMINAL.has(view.status)) return view
    await sleep(POLL_INTERVAL_MS)
    view = await deps.speech.getAnalysis(caller, view.analysisId, deps.traceId, expected)
  }
  if (TERMINAL.has(view.status)) return view
  throw new JmError('JM_PACE_MEASURE_FAILED', '参考语速测量超时，请稍后重试')
}

function measurementEvidence(view: SpeechAnalysisView | null): JmJsonObject | null {
  if (!view?.analysis) return null
  return JSON.parse(JSON.stringify(view.analysis)) as JmJsonObject
}

function measurementNumbers(view: SpeechAnalysisView | null) {
  const rate = view?.analysis?.speechRate
  return {
    speed: rate?.value ?? null,
    spokenCharacters: rate?.spokenCharacters ?? null,
    effectiveMs: rate?.effectiveMs ?? null,
  }
}

function failureStatusOf(error: JmError): JmPaceMeasurementStatus {
  return error.code === 'JM_PACE_MEASURE_FAILED' ? 'failed' : 'rejected'
}

async function recordFailure(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  { view, pending }: { view: SpeechAnalysisView | null; pending: JmJsonObject | undefined },
  error: JmError,
): Promise<void> {
  const numbers = measurementNumbers(view)
  await deps.store.createPaceMeasurement({
    id: `jmpm_${randomUUID()}`,
    taskId: task.id,
    scope: context.scope,
    analysisId: view?.analysisId ?? null,
    status: failureStatusOf(error),
    profileKey: view?.profileKey ?? JM_SPEECH_ANALYSIS_PROFILE,
    speed: numbers.speed,
    spokenCharacters: numbers.spokenCharacters,
    effectiveMs: numbers.effectiveMs,
    errorCode: error.code,
    errorMessage: error.message,
    evidence: pending ?? measurementEvidence(view),
    createdByUserId: context.userId,
    now: deps.now(),
  })
}

function asJmError(error: unknown): JmError {
  if (error instanceof JmError) return error
  if (error instanceof JmStoreConflictError) return storeConflictAsJmError(error)
  const detail = error instanceof Error && error.message.length > 0 ? `：${error.message}` : ''
  return new JmError('JM_PACE_MEASURE_FAILED', `参考语速未校准，继续使用当前语速${detail}`)
}

type MeasuredPace = {
  effectiveMs: number | null
  order?: JmJsonObject
  previous?: JmPaceMeasurementRecord
  profile: JmPaceProfile
  analysis: JmPaceAnalysis
}

async function measureReferencePace(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  voice: JmTaskMediaRecord,
): Promise<MeasuredPace> {
  const order = await resolvePaceOrder(deps, context, task, voice).catch(async (error: unknown) => {
    const failure = asJmError(error)
    await recordFailure(deps, context, task, { view: null, pending: undefined }, failure).catch(
      () => undefined,
    )
    throw failure
  })
  if (order.file) return measureFilePace({ deps, context, task, voice, ...order, waitMs: waitMs() })
  let pending: JmJsonObject | undefined
  let view: SpeechAnalysisView | null = null
  try {
    const { key } = order
    let request: SpeechAnalysisLookupInput
    let submitted: SpeechAnalysisView
    if (order.recover) {
      pending = { pendingKey: key, taskVersion: task.version, parameters: order.parameters ?? null }
      const found = await lookupPace(deps, context, voice, order)
      request = found.request
      submitted = found.submitted
      pending.parameters = found.parameters
    } else {
      request = speechAnalysisInput(key, voice, order.parameters)
      const grant = await issueTaskReadGrant(deps, context, task.id, 'voice', 'transfer')
      if (grant.versionId !== voice.platformVersionId)
        throw new JmError('JM_TASK_CONFLICT', '音色已更换，请刷新后再测量')
      pending = { pendingKey: key, taskVersion: task.version, parameters: order.parameters }
      submitted = await deps.speech.submitAnalysis(
        callerOf(context),
        {
          ...request,
          source: { readGrant: { ...request.source.readGrant, url: grant.url, expiresAt: grant.expiresAt } },
        },
        deps.traceId,
      )
    }
    view = submitted
    view = await waitForAnalysis(deps, context, submitted, request)
    pending = undefined
    return {
      effectiveMs: measurementNumbers(view).effectiveMs,
      profile: buildPaceProfile(view),
      analysis: buildPaceSnapshot(view),
    }
  } catch (error) {
    if (reservationDenied(error)) pending = undefined
    const jmError = asJmError(error)
    await recordFailure(deps, context, task, { view, pending }, jmError).catch(() => undefined)
    throw jmError
  }
}

function plannedFieldsOf(
  task: PlanningTask,
  profile: JmPaceProfile,
): { segments?: JmSegment[]; timing?: JmTiming } {
  if (task.script.trim().length === 0) return {}
  const planned = planTaskSegments({
    script: task.script,
    speed: profile.speed,
    durationSource: task.durationSource,
    expectedSeconds: task.expectedSeconds,
    benchmarkSeconds: task.benchmarkSeconds,
    previous: task.segments,
  })
  const carried = carryPromptOverrides(task.segments, planned.segments)
  const segments = refreshSegmentPrompts({
    ...(task.kind === 'narration' ? { id: task.id, roundKey: task.roundKey } : {}),
    shootingMode: task.shootingMode,
    wardrobe: task.wardrobe,
    scene: task.scene,
    segments: carried,
  })
  return { segments, timing: planned.timing }
}

function calibrationStoreInput(
  context: JmProjectContext,
  task: JmTaskRecord,
  measured: MeasuredPace,
  mode: 'measure' | 'apply',
  now: Date,
): JmCalibrateTaskStoreInput {
  const update: JmUpdateTaskStoreInput = {
    taskId: task.id,
    expectedVersion: task.version,
    scope: context.scope,
    name: task.name,
    script: task.script,
    scene: task.scene,
    speed: mode === 'apply' ? measured.profile.speed : task.speed,
    budget: task.budget,
    ...(mode === 'apply' ? plannedFieldsOf(task, measured.profile) : {}),
    paceProfile: measured.profile,
    paceAnalysis: measured.analysis,
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    modelParameters: task.modelParameters,
    now,
  }
  return {
    update,
    measurement: {
      id: `jmpm_${randomUUID()}`,
      analysisId: measured.profile.analysis_id,
      profileKey: measured.profile.profile_key,
      speed: measured.profile.speed,
      spokenCharacters: measured.profile.spoken_characters,
      effectiveMs: measured.effectiveMs,
      evidence: measured.order
        ? { ...measured.order, mode, appliedVersion: task.version + 1 }
        : measured.analysis.evidence,
      createdByUserId: context.userId,
      now,
    },
  }
}

export type CalibratePaceResult = {
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
  profile: JmPaceProfile
  analysis: JmPaceAnalysis
  measurement: JmPaceMeasurementRecord
}

export async function calibrateTaskPace(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  mode: 'measure' | 'apply' = 'apply',
): Promise<CalibratePaceResult> {
  const media = await deps.store.taskMediaFor(task.id, context.scope)
  const voice = media.find((entry) => entry.role === 'voice')
  if (!voice) throw new JmError('JM_VOICE_REQUIRED', '请先上传音色参考音频')
  const planningTask = mode === 'apply' ? await forPlanning(deps, context, task) : task
  const measured = await measureReferencePace(deps, context, task, voice)
  const previous = measured.previous
  if (previous?.evidence?.appliedVersion === task.version && previous.evidence.mode === mode)
    return { task, media, profile: measured.profile, analysis: measured.analysis, measurement: previous }
  let stored: { task: JmTaskRecord; measurement: JmPaceMeasurementRecord }
  try {
    stored = await deps.store.applyPaceCalibration(
      calibrationStoreInput(context, planningTask, measured, mode, deps.now()),
    )
  } catch (error) {
    throw asJmError(error)
  }
  return {
    task: stored.task,
    media,
    profile: measured.profile,
    analysis: measured.analysis,
    measurement: stored.measurement,
  }
}
