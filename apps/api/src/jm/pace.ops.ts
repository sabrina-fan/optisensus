import { randomUUID } from 'node:crypto'
import type { SpeechAnalysisView } from '../mp-006-analysis-views.ts'
import type { SpeechAnalysisSubmitInput } from '../mp-006-contract.ts'
import type { JmCalibrateTaskStoreInput, JmUpdateTaskStoreInput } from '../jm-store-types.ts'
import type { ModelCapabilityView } from '../mp-005-views.ts'
import { JmError, JmStoreConflictError, storeConflictAsJmError } from './errors.ts'
import { issueTaskReadGrant } from './media.ops.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import {
  buildPaceProfile,
  buildPaceSnapshot,
  JM_PACE_ANALYSIS,
  JM_PACE_MODEL_PARAMETERS,
  JM_PACE_NORMALIZATION,
  JM_SPEECH_ANALYSIS_PROFILE,
  paceIdempotencyKey,
} from './pace-calibration.ts'
import { pacePolicyFingerprint } from './pace-policy.ts'
import { carryPromptOverrides, refreshSegmentPrompts } from './prompt-edits.ts'
import { planTaskSegments } from './segmentation.ops.ts'
import { modelAvailabilityError } from './transcription-policy.ts'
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

type SpeechAnalysisInputFields = {
  idempotencyKey: string
  grant: { url: string; expiresAt: string }
  voice: JmTaskMediaRecord
}

function speechAnalysisInput(input: SpeechAnalysisInputFields): SpeechAnalysisSubmitInput {
  const { idempotencyKey, grant, voice } = input
  return {
    idempotencyKey,
    source: {
      readGrant: {
        url: grant.url,
        expiresAt: grant.expiresAt,
        sha256: voice.sha256,
        byteSize: voice.byteSize,
        objectVersion: voice.platformVersionId,
      },
    },
    normalization: JM_PACE_NORMALIZATION,
    model: {
      purpose: 'speech.analyze',
      profileKey: JM_SPEECH_ANALYSIS_PROFILE,
      parameters: JM_PACE_MODEL_PARAMETERS,
    },
    analysis: JM_PACE_ANALYSIS,
  }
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
  const unavailable = modelAvailabilityError(profile)
  if (unavailable) throw unavailable
  return profile
}

function waitMs(): number {
  const raw = Number(process.env.OPTISENSUS_JM_PACE_WAIT_MS ?? DEFAULT_WAIT_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_WAIT_MS
}

async function waitForAnalysis(
  deps: JmOperationDeps,
  context: JmProjectContext,
  submitted: SpeechAnalysisView,
): Promise<SpeechAnalysisView> {
  const caller = callerOf(context)
  let view = submitted
  const attempts = Math.max(1, Math.ceil(waitMs() / POLL_INTERVAL_MS))
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (TERMINAL.has(view.status)) return view
    await sleep(POLL_INTERVAL_MS)
    try {
      view = await deps.speech.getAnalysis(caller, view.analysisId, deps.traceId)
    } catch (error) {
      await deps.speech.cancelAnalysis(caller, view.analysisId, deps.traceId).catch(() => undefined)
      throw error
    }
  }
  if (TERMINAL.has(view.status)) return view
  await deps.speech.cancelAnalysis(caller, view.analysisId, deps.traceId).catch(() => undefined)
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
  view: SpeechAnalysisView | null,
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
    evidence: measurementEvidence(view),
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
  view: SpeechAnalysisView
  profile: JmPaceProfile
  analysis: JmPaceAnalysis
}

async function measureReferencePace(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  voice: JmTaskMediaRecord,
): Promise<MeasuredPace> {
  const measurements = await deps.store.paceMeasurementsFor(task.id, context.scope)
  let view: SpeechAnalysisView | null = null
  try {
    const capability = await analysisCapability(deps, context)
    const policyFingerprint = pacePolicyFingerprint({
      scope: { ...context.scope, userId: context.userId },
      voice,
      capability,
    })
    const grant = await issueTaskReadGrant(deps, context, task.id, 'voice', 'transfer')
    const idempotencyKey = paceIdempotencyKey(
      task.id,
      task.version,
      voice.sha256,
      measurements,
      policyFingerprint,
    )
    const submitted = await deps.speech.submitAnalysis(
      callerOf(context),
      speechAnalysisInput({ idempotencyKey, grant, voice }),
      deps.traceId,
    )
    view = submitted
    view = await waitForAnalysis(deps, context, submitted)
    return { view, profile: buildPaceProfile(view), analysis: buildPaceSnapshot(view) }
  } catch (error) {
    const jmError = asJmError(error)
    await recordFailure(deps, context, task, view, jmError).catch(() => undefined)
    throw jmError
  }
}

function plannedFieldsOf(
  task: JmTaskRecord,
  profile: JmPaceProfile,
): { segments?: JmSegment[]; timing?: JmTiming } {
  if (task.script.trim().length === 0) return {}
  const planned = planTaskSegments({
    script: task.script,
    speed: profile.speed,
    durationSource: task.durationSource,
    expectedSeconds: task.expectedSeconds,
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
  const numbers = measurementNumbers(measured.view)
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
      analysisId: measured.view.analysisId,
      profileKey: measured.view.profileKey,
      speed: measured.profile.speed,
      spokenCharacters: numbers.spokenCharacters,
      effectiveMs: numbers.effectiveMs,
      evidence: measurementEvidence(measured.view),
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
  const measured = await measureReferencePace(deps, context, task, voice)
  let stored: { task: JmTaskRecord; measurement: JmPaceMeasurementRecord }
  try {
    stored = await deps.store.applyPaceCalibration(
      calibrationStoreInput(context, task, measured, mode, deps.now()),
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
