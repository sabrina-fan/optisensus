import { randomUUID } from 'node:crypto'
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
  JM_PACE_MODEL_PARAMETERS,
  JM_PACE_NORMALIZATION,
  JM_SPEECH_ANALYSIS_PROFILE,
} from './pace-calibration.ts'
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

function speechAnalysisInput(idempotencyKey: string, voice: JmTaskMediaRecord): SpeechAnalysisLookupInput {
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
      parameters: JM_PACE_MODEL_PARAMETERS,
    },
    analysis: JM_PACE_ANALYSIS,
  }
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
  { view, pendingKey }: { view: SpeechAnalysisView | null; pendingKey: string | undefined },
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
    evidence: pendingKey ? { pendingKey, taskVersion: task.version } : measurementEvidence(view),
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
  let pendingKey: string | undefined
  let view: SpeechAnalysisView | null = null
  try {
    const { key, recover } = await resolvePaceOrder(deps, context, task, voice)
    const caller = callerOf(context)
    const request = speechAnalysisInput(key, voice)
    let submitted: SpeechAnalysisView
    if (recover) {
      pendingKey = key
      submitted = await deps.speech.lookupAnalysis(caller, request, deps.traceId)
    } else {
      const grant = await issueTaskReadGrant(deps, context, task.id, 'voice', 'transfer')
      if (grant.versionId !== voice.platformVersionId)
        throw new JmError('JM_TASK_CONFLICT', '音色已更换，请刷新后再测量')
      pendingKey = key
      submitted = await deps.speech.submitAnalysis(
        caller,
        {
          ...request,
          source: { readGrant: { ...request.source.readGrant, url: grant.url, expiresAt: grant.expiresAt } },
        },
        deps.traceId,
      )
    }
    view = submitted
    view = await waitForAnalysis(deps, context, submitted, request)
    pendingKey = undefined
    return { view, profile: buildPaceProfile(view), analysis: buildPaceSnapshot(view) }
  } catch (error) {
    if (reservationDenied(error)) pendingKey = undefined
    const jmError = asJmError(error)
    await recordFailure(deps, context, task, { view, pendingKey }, jmError).catch(() => undefined)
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
