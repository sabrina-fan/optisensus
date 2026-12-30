import {
  LOCAL_SILENCE,
  recoveryStatus,
  reviewOrders,
  resolveReviewModels,
  type ReviewModelPair,
} from './segment-review-models.ts'
import { randomUUID } from 'node:crypto'
import { accessFail } from '../access-policy.ts'
import { JmError } from './errors.ts'
import { segmentPromptOf } from './segment-state.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import {
  executeReview,
  failureOutcome,
  transferGrant,
  type ReviewExecution,
  type ReviewOutcome,
} from './segment-review-evaluate.ts'
import { loadBundle, requireSegmentIndex, type SegmentStateBundle } from './segment-ops-shared.ts'
import {
  segmentStateForTask,
  type JmSegmentReviewSegmentView,
  type JmSegmentReviewView,
  type JmSegmentReviewsState,
} from './segment-views.ts'
import type { ReviewInput } from './speech-review.ts'
import type { JmSegmentReviewRecord, JmSegmentVersionRecord } from './segment-types.ts'
import type { JmTaskRecord } from './types.ts'
import { readGrantView, type JmReadGrantView } from './views.ts'

export async function readSegmentReviews(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<JmSegmentReviewsState> {
  return withRecovery(await loadBundle(deps, context, taskId), context.userId)
}

function withRecovery({ state, reviews }: SegmentStateBundle, userId: string) {
  const byId = new Map(reviews.map((r) => [r.id, r]))
  const segments = state.segments.map((segment) => {
    const row = segment.latestReview && byId.get(segment.latestReview.reviewId)
    return { ...segment, recovery: row && !segment.confirmation ? recoveryStatus(row, userId) : null }
  })
  return { ...state, segments }
}

export async function requireSegmentReviewReady(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
): Promise<JmSegmentReviewsState> {
  const [versions, reviews, confirmations] = await Promise.all([
    deps.store.segmentVersionsForTask(task.id, context.scope),
    deps.store.segmentReviewsForTask(task.id, context.scope),
    deps.store.segmentConfirmationsForTask(task.id, context.scope),
  ])
  const state = segmentStateForTask(task, versions, reviews, confirmations)
  const blockers = state.blockers.filter((blocker) => blocker.code !== 'missing_video')
  if (task.segments.length > 0 && blockers.length > 0) {
    throw new JmError('JM_SEGMENT_REVIEW_REQUIRED', blockers.map((blocker) => blocker.message).join('；'))
  }
  return state
}

function reviewableSegment(
  bundle: SegmentStateBundle,
  segmentIndex: number,
): JmSegmentReviewSegmentView | null {
  requireSegmentIndex(bundle.task, segmentIndex)
  const view = bundle.state.segments[segmentIndex]
  if (!view || view.activeVersionId === null) {
    throw new JmError('JM_SEGMENT_VERSION_NOT_FOUND', '该片段还没有可复核的视频')
  }
  if (view.state === 'passed' || view.state === 'confirmed') return null
  return view
}

function reviewActiveVersion(
  versions: readonly JmSegmentVersionRecord[],
  activeVersionId: string,
): JmSegmentVersionRecord {
  const active = versions.find((version) => version.id === activeVersionId && version.isActive)
  if (!active) throw new JmError('JM_SEGMENT_VERSION_NOT_FOUND', '该片段还没有可复核的视频')
  return active
}

type BeginReviewWork = {
  deps: JmOperationDeps
  context: JmProjectContext
  taskId: string
  segmentIndex: number
  active: JmSegmentVersionRecord
  models: ReviewModelPair
}

async function beginReviewRecord(input: BeginReviewWork): Promise<JmSegmentReviewRecord> {
  return input.deps.store.beginSegmentReview({
    id: `jmrv_v2_${randomUUID()}`,
    taskId: input.taskId,
    scope: input.context.scope,
    segmentIndex: input.segmentIndex,
    versionId: input.active.id,
    profileKey: input.models.transcription.profileKey,
    modelParameters: input.models.transcription.parameters,
    analysisProfileKey: input.models.analysis?.profileKey ?? LOCAL_SILENCE,
    analysisParameters: input.models.analysis?.parameters ?? {},
    reviewTrigger: 'manual',
    createdByUserId: input.context.userId,
    now: input.deps.now(),
  })
}

type ReviewRun = {
  deps: JmOperationDeps
  context: JmProjectContext
  taskId: string
  reviewId: string
  execution: ReviewExecution
}

function completeReviewRun(input: ReviewRun, outcome: ReviewOutcome) {
  return input.deps.store.completeSegmentReview({
    id: input.reviewId,
    taskId: input.taskId,
    scope: input.context.scope,
    status: outcome.status,
    check: outcome.check,
    platformTranscriptionId: input.execution.progress.transcriptionId,
    platformAnalysisId: input.execution.progress.analysisId,
    now: input.deps.now(),
  })
}

const runningReviews = new Set<string>()

async function recordReviewOutcome(input: ReviewRun): Promise<void> {
  runningReviews.add(input.reviewId)
  try {
    const outcome = await executeReview(input.execution).catch((error) =>
      failureOutcome(error, input.execution),
    )
    await completeReviewRun(input, outcome)
  } finally {
    runningReviews.delete(input.reviewId)
  }
}

function interruptedReview(view: JmSegmentReviewSegmentView, previous?: JmSegmentReviewRecord) {
  if (view.state !== 'reviewing') return null
  if (!previous || previous.id !== view.latestReview?.reviewId || runningReviews.has(previous.id)) {
    throw new JmError('JM_SEGMENT_REVIEW_ACTIVE', '该片段正在复核，请稍候')
  }
  return previous
}

function reviewProgress(
  resume: ReviewExecution['resume'],
  models: ReviewModelPair,
  previous?: JmSegmentReviewRecord,
): ReviewExecution['progress'] {
  return {
    pending: resume,
    transcriptionId: previous?.platformTranscriptionId ?? null,
    analysisId: models.analysis ? (previous?.platformAnalysisId ?? null) : null,
  }
}

function checkReviewOwner(
  bundle: SegmentStateBundle,
  view: JmSegmentReviewSegmentView,
  userId: string,
  input: ReviewInput,
) {
  const latest = bundle.reviews.find((row) => row.id === view.latestReview?.reviewId)
  const status = recoveryStatus(latest, userId)
  if (status === 'foreign') throw new JmError('JM_AUTHORIZATION_DENIED', '请由发起复核的账号找回原单。')
  if (status === 'unverified')
    throw new JmError('JM_TASK_CONFLICT', '无法核实历史复核原单，未重新提交，请人工核对。')
  if (input.resumeReviewId && input.resumeReviewId !== latest?.id)
    throw new JmError('JM_TASK_CONFLICT', '复核记录已变化，请刷新核对。')
}

function completedLocalReview(view: JmSegmentReviewSegmentView, input: ReviewInput) {
  const review = view.latestReview
  return (
    review?.analysisProfileKey === LOCAL_SILENCE && review.check?.assessment_version && !input.resumeReviewId
  )
}

export async function startSegmentReview(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  segmentIndex: number,
  input: ReviewInput,
): Promise<{ state: JmSegmentReviewsState; review: JmSegmentReviewView | null }> {
  const bundle = await loadBundle(deps, context, taskId)
  const segmentView = reviewableSegment(bundle, segmentIndex)
  if (segmentView === null) return { state: withRecovery(bundle, context.userId), review: null }
  checkReviewOwner(bundle, segmentView, context.userId, input)
  const active = reviewActiveVersion(bundle.versions, segmentView.activeVersionId!)
  const history = bundle.reviews.filter(
    (row) => row.versionId === active.id && row.createdByUserId === context.userId,
  )
  if (completedLocalReview(segmentView, input))
    return { state: withRecovery(bundle, context.userId), review: segmentView.latestReview }
  const {
    models,
    latest: previous,
    lookupOnly,
    orders,
    resume,
  } = await resolveReviewModels(deps, context, input, history)
  const interrupted = interruptedReview(segmentView, previous)
  const sourceGrant = resume ? null : await transferGrant(deps, context, active.platformVersionId)
  const review =
    interrupted ??
    (await beginReviewRecord({
      deps,
      context,
      taskId,
      segmentIndex,
      active,
      models,
    }))
  const execution: ReviewExecution = {
    deps,
    context,
    task: bundle.task,
    segmentIndex,
    activeVersion: active,
    versions: bundle.versions,
    reviews: bundle.reviews,
    models,
    sourceGrant,
    lookupOnly,
    orders: reviewOrders(review.id, orders, resume),
    resume,
    progress: reviewProgress(resume, models, previous),
  }
  await recordReviewOutcome({ deps, context, taskId, reviewId: review.id, execution })
  const state = await readSegmentReviews(deps, context, taskId)
  const latest = state.segments[segmentIndex]?.latestReview ?? null
  return { state, review: latest }
}

function confirmableSegment(
  bundle: SegmentStateBundle,
  segmentIndex: number,
  versionId: string,
): JmSegmentReviewSegmentView {
  requireSegmentIndex(bundle.task, segmentIndex)
  const view = bundle.state.segments[segmentIndex]
  if (!view || view.activeVersionId === null) {
    throw new JmError('JM_SEGMENT_VERSION_NOT_FOUND', '该片段还没有可确认的视频')
  }
  if (view.activeVersionId !== versionId) {
    throw new JmError('JM_TASK_CONFLICT', '片段版本已变化，请刷新后重新试听确认')
  }
  if (view.state === 'reviewing') {
    throw new JmError('JM_SEGMENT_REVIEW_ACTIVE', '该片段正在复核，请稍候')
  }
  if (view.latestReview === null) {
    throw new JmError('JM_SEGMENT_REVIEW_REQUIRED', '请先完成本段语音复核，再试听确认')
  }
  return view
}

export async function confirmSegment(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  segmentIndex: number,
  versionId: string,
): Promise<JmSegmentReviewsState> {
  const bundle = await loadBundle(deps, context, taskId)
  const segmentView = confirmableSegment(bundle, segmentIndex, versionId)
  const active = bundle.versions.find(
    (version) => version.id === segmentView.activeVersionId && version.isActive,
  )
  if (!active) throw new JmError('JM_SEGMENT_VERSION_NOT_FOUND', '该片段还没有可确认的视频')
  const now = deps.now()
  await deps.store.confirmSegment({
    id: `jmcf_${randomUUID()}`,
    taskId,
    scope: context.scope,
    segmentIndex,
    versionId,
    confirmedByUserId: context.userId,
    confirmedAt: now,
    now,
  })
  return readSegmentReviews(deps, context, taskId)
}

export async function restoreSegmentVersion(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  segmentIndex: number,
  versionId: string,
): Promise<JmSegmentReviewsState> {
  const bundle = await loadBundle(deps, context, taskId)
  const { task, versions } = bundle
  requireSegmentIndex(task, segmentIndex)
  const target = versions.find((version) => version.id === versionId && version.segmentIndex === segmentIndex)
  if (!target) {
    throw new JmError('JM_SEGMENT_VERSION_NOT_FOUND', '片段版本不存在或无权访问')
  }
  if (target.isActive) return withRecovery(bundle, context.userId)
  await deps.store.restoreSegmentVersion({
    observedPrompt: segmentPromptOf(task.segments[segmentIndex]),
    taskId,
    scope: context.scope,
    segmentIndex,
    versionId,
    now: deps.now(),
  })
  return readSegmentReviews(deps, context, taskId)
}

export async function issueSegmentReadGrant(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  segmentIndex: number,
  input: { purpose: 'preview' | 'transfer'; versionId: string | null },
): Promise<JmReadGrantView> {
  const bundle = await loadBundle(deps, context, taskId)
  const { task, versions } = bundle
  requireSegmentIndex(task, segmentIndex)
  const version =
    input.versionId === null
      ? versions.find((entry) => entry.segmentIndex === segmentIndex && entry.isActive)
      : versions.find((entry) => entry.id === input.versionId && entry.segmentIndex === segmentIndex)
  if (!version) {
    throw new JmError('JM_SEGMENT_VERSION_NOT_FOUND', '片段版本不存在或无权访问')
  }
  const grant = await deps.platform.issueReadGrant(
    callerOf(context),
    version.platformVersionId,
    input.purpose,
  )
  const valid =
    grant.versionId === version.platformVersionId &&
    grant.purpose === input.purpose &&
    grant.method === 'GET' &&
    grant.url.length > 0 &&
    Number.isFinite(Date.parse(grant.expiresAt))
  if (!valid) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  return readGrantView(grant, input.purpose)
}

export async function gateSegmentReviews(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<{ ready: true; blockers: [] }> {
  const state = await readSegmentReviews(deps, context, taskId)
  if (!state.ready) {
    throw new JmError(
      'JM_SEGMENT_REVIEW_REQUIRED',
      state.blockers.map((blocker) => blocker.message).join('；'),
    )
  }
  return { ready: true, blockers: [] }
}
