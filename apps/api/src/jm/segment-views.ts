import type {
  JmSegmentConfirmationRecord,
  JmSegmentReviewRecord,
  JmSegmentVersionRecord,
} from './segment-types.js'
import type { JmJsonObject, JmTaskRecord } from './types.js'
import { openingActivitySecondsOf, JM_REVIEW_POLICY } from './speech-review.js'
import { segmentPromptOf, segmentTextOf, versionPromptOf } from './segment-state.js'

type JmSegmentReviewPolicyView = {
  fileAsrProfileKey?: string
  silence: { noiseDb: number; minDurationMs: number }
  gapThresholdMs: number
  assessmentVersion: number
  note: string
}

type JmSegmentConfirmationView = {
  versionId: string
  confirmedAt: string
}

export type JmSegmentReviewView = {
  reviewId: string
  versionId: string
  status: JmSegmentReviewRecord['status']
  trigger: JmSegmentReviewRecord['reviewTrigger']
  profileKey: string
  parameters: JmJsonObject
  analysisProfileKey: string
  analysisParameters: JmJsonObject
  transcriptionId: string | null
  analysisId: string | null
  check: JmJsonObject | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

type JmSegmentVersionView = {
  versionId: string
  segmentIndex: number
  versionNumber: number
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  isActive: boolean
  createdAt: string
  updatedAt: string
  reviews: JmSegmentReviewView[]
  confirmation: JmSegmentConfirmationView | null
}

type JmSegmentReviewState = 'unreviewed' | 'reviewing' | 'review' | 'passed' | 'confirmed'

export type JmSegmentReviewSegmentView = {
  index: number
  text: string
  openingActivitySeconds: number
  activeVersionId: string | null
  versionNumber: number | null
  state: JmSegmentReviewState
  automatedStatus: JmSegmentReviewRecord['status'] | null
  latestReview: JmSegmentReviewView | null
  check: JmJsonObject | null
  confirmation: JmSegmentConfirmationView | null
  versions: JmSegmentVersionView[]
}

type JmSegmentReviewBlocker = {
  segmentIndex: number | null
  code: 'missing_video' | 'review_required' | 'reviewing' | 'missing_segments'
  message: string
}

export type JmSegmentReviewsState = {
  policy: JmSegmentReviewPolicyView
  taskId: string
  taskStatus: 'draft' | 'reviewing' | 'review' | 'complete'
  ready: boolean
  blockers: JmSegmentReviewBlocker[]
  segments: JmSegmentReviewSegmentView[]
}

function reviewView(review: JmSegmentReviewRecord): JmSegmentReviewView {
  return {
    reviewId: review.id,
    versionId: review.versionId,
    status: review.status,
    trigger: review.reviewTrigger,
    profileKey: review.profileKey,
    parameters: { ...review.modelParameters },
    analysisProfileKey: review.analysisProfileKey,
    analysisParameters: { ...review.analysisParameters },
    transcriptionId: review.platformTranscriptionId,
    analysisId: review.platformAnalysisId,
    check: review.check === null ? null : { ...review.check },
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    completedAt: review.completedAt,
  }
}

function confirmationView(confirmation: JmSegmentConfirmationRecord): JmSegmentConfirmationView {
  return { versionId: confirmation.versionId, confirmedAt: confirmation.confirmedAt }
}

function segmentPolicyView(): JmSegmentReviewPolicyView {
  const fileAsrProfileKey = process.env.OPTISENSUS_FILE_ASR_PROFILE
  return {
    ...(fileAsrProfileKey !== undefined && { fileAsrProfileKey }),
    silence: { ...JM_REVIEW_POLICY.silence },
    gapThresholdMs: JM_REVIEW_POLICY.gapThresholdMs,
    assessmentVersion: JM_REVIEW_POLICY.assessmentVersion,
    note:
      fileAsrProfileKey === undefined
        ? JM_REVIEW_POLICY.note
        : '百炼转写台词，本地用 FFmpeg 检测静音，并在本地比对音高和漏词。口型、音色及识别歧义仍需试听检查。',
  }
}

function stateOf(
  latest: JmSegmentReviewRecord | null,
  confirmation: JmSegmentConfirmationRecord | null,
): JmSegmentReviewState {
  if (confirmation) return 'confirmed'
  if (latest?.status === 'reviewing') return 'reviewing'
  if (latest?.status === 'passed') return 'passed'
  if (latest?.status === 'review') return 'review'
  return 'unreviewed'
}

function checkWithConfirmation(
  check: JmJsonObject | null,
  confirmation: JmSegmentConfirmationRecord | null,
): JmJsonObject | null {
  if (!confirmation) return check
  return {
    ...check,
    status: 'confirmed',
    manual_confirmed_at: confirmation.confirmedAt,
  }
}

function reasonList(check: JmJsonObject | null): string[] {
  if (!check || !Array.isArray(check.reasons)) return []
  return check.reasons.filter((item): item is string => typeof item === 'string')
}

function blockerMessage(index: number, check: JmJsonObject | null): string {
  const reasons = reasonList(check)
  const detail = reasons.length > 0 ? reasons.join('；') : '尚未完成语音复核'
  return `第${index + 1}段需要试听：${detail}。原视频已保留，确认完整后可点击“已试听，确认本段完整”，否则请手动重新生成或导入修正视频`
}

function versionViewOf(
  version: JmSegmentVersionRecord,
  orderedReviews: readonly JmSegmentReviewRecord[],
  confirmationByVersion: ReadonlyMap<string, JmSegmentConfirmationRecord>,
): JmSegmentVersionView {
  const reviews = orderedReviews.filter((review) => review.versionId === version.id).map(reviewView)
  const confirmation = confirmationByVersion.get(version.id) ?? null
  return {
    versionId: version.id,
    segmentIndex: version.segmentIndex,
    versionNumber: version.versionNumber,
    fileName: version.fileName,
    contentType: version.contentType,
    byteSize: version.byteSize,
    sha256: version.sha256,
    isActive: version.isActive,
    createdAt: version.createdAt,
    updatedAt: version.updatedAt,
    reviews,
    confirmation: confirmation ? confirmationView(confirmation) : null,
  }
}

type SegmentSnapshot = {
  view: JmSegmentReviewSegmentView
  active: JmSegmentVersionRecord | null
  state: JmSegmentReviewState
  latest: JmSegmentReviewRecord | null
}

function segmentVersionsOf(
  index: number,
  versions: readonly JmSegmentVersionRecord[],
): JmSegmentVersionRecord[] {
  return versions
    .filter((version) => version.segmentIndex === index)
    .sort((left, right) => left.versionNumber - right.versionNumber || left.id.localeCompare(right.id))
}

function activeReviewsFor(
  active: JmSegmentVersionRecord | null,
  orderedReviews: readonly JmSegmentReviewRecord[],
): JmSegmentReviewRecord[] {
  if (!active) return []
  return orderedReviews.filter((review) => review.versionId === active.id)
}

function segmentViewOfSnapshots(input: {
  index: number
  task: JmTaskRecord
  versionsView: JmSegmentVersionView[]
  active: JmSegmentVersionRecord | null
  latest: JmSegmentReviewRecord | null
  confirmation: JmSegmentConfirmationRecord | null
  state: JmSegmentReviewState
}): JmSegmentReviewSegmentView {
  const segment = input.task.segments[input.index]
  const prompt = input.active
    ? versionPromptOf(input.task.generationState, input.active)
    : segmentPromptOf(segment)
  return {
    index: input.index,
    text: segmentTextOf(segment),
    openingActivitySeconds: openingActivitySecondsOf(prompt),
    activeVersionId: input.active ? input.active.id : null,
    versionNumber: input.active ? input.active.versionNumber : null,
    state: input.state,
    automatedStatus: input.latest ? input.latest.status : null,
    latestReview: input.latest ? reviewView(input.latest) : null,
    check: checkWithConfirmation(input.latest ? input.latest.check : null, input.confirmation),
    confirmation: input.confirmation ? confirmationView(input.confirmation) : null,
    versions: input.versionsView,
  }
}

function segmentSnapshotOf(
  index: number,
  task: JmTaskRecord,
  versions: readonly JmSegmentVersionRecord[],
  orderedReviews: readonly JmSegmentReviewRecord[],
  confirmationByVersion: ReadonlyMap<string, JmSegmentConfirmationRecord>,
): SegmentSnapshot {
  const segmentVersions = segmentVersionsOf(index, versions)
  const active = segmentVersions.find((version) => version.isActive) ?? null
  const versionsView = segmentVersions.map((version) =>
    versionViewOf(version, orderedReviews, confirmationByVersion),
  )
  const activeReviews = activeReviewsFor(active, orderedReviews)
  const latest = activeReviews[activeReviews.length - 1] ?? null
  const confirmation = active ? (confirmationByVersion.get(active.id) ?? null) : null
  const state = stateOf(latest, confirmation)
  const view = segmentViewOfSnapshots({
    index,
    task,
    versionsView,
    active,
    latest,
    confirmation,
    state,
  })
  return { view, active, state, latest }
}

function blockerOf(index: number, snapshot: SegmentSnapshot): JmSegmentReviewBlocker | null {
  if (!snapshot.active) {
    return { segmentIndex: index, code: 'missing_video', message: `第${index + 1}段还没有视频` }
  }
  if (snapshot.state === 'reviewing') {
    return {
      segmentIndex: index,
      code: 'reviewing',
      message: `第${index + 1}段正在复核，请稍候`,
    }
  }
  if (snapshot.state !== 'review' && snapshot.state !== 'unreviewed') return null
  const check = snapshot.state === 'review' ? (snapshot.latest?.check ?? null) : null
  return {
    segmentIndex: index,
    code: 'review_required',
    message: blockerMessage(index, check),
  }
}

function taskStatusOf(segments: readonly JmSegmentReviewSegmentView[]): JmSegmentReviewsState['taskStatus'] {
  const hasReviewing = segments.some((segment) => segment.state === 'reviewing')
  const hasReview = segments.some((segment) => segment.state === 'review')
  const allReady =
    segments.length > 0 &&
    segments.every((segment) => segment.state === 'passed' || segment.state === 'confirmed')
  if (hasReviewing) return 'reviewing'
  if (hasReview) return 'review'
  return allReady ? 'complete' : 'draft'
}

export function segmentStateForTask(
  task: JmTaskRecord,
  versions: readonly JmSegmentVersionRecord[],
  reviews: readonly JmSegmentReviewRecord[],
  confirmations: readonly JmSegmentConfirmationRecord[],
): JmSegmentReviewsState {
  const orderedReviews = [...reviews].sort(
    (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  )
  const confirmationByVersion = new Map(confirmations.map((entry) => [entry.versionId, entry]))
  const snapshots: SegmentSnapshot[] = []
  for (let index = 0; index < task.segments.length; index += 1) {
    snapshots.push(segmentSnapshotOf(index, task, versions, orderedReviews, confirmationByVersion))
  }
  const segments = snapshots.map((snapshot) => snapshot.view)
  const blockers: JmSegmentReviewBlocker[] = []
  if (task.segments.length === 0) {
    blockers.push({
      segmentIndex: null,
      code: 'missing_segments',
      message: '任务还没有可复核片段，请先准备文案分段与生成结果',
    })
  }
  for (let index = 0; index < snapshots.length; index += 1) {
    const blocker = blockerOf(index, snapshots[index]!)
    if (blocker) blockers.push(blocker)
  }
  return {
    policy: segmentPolicyView(),
    taskId: task.id,
    taskStatus: taskStatusOf(segments),
    ready: blockers.length === 0,
    blockers,
    segments,
  }
}
