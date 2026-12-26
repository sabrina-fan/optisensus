import { runAdapter } from '../adapter.mts'
import type { JmFirstSegmentSource, JmTailFrameState } from '../../../apps/api/src/jm/types.ts'

const { buildPlan, segmentPosition } = await import('../../../apps/api/src/jm/generation-plan.ts')
const { tailFramePolicyFingerprint } = await import('../../../apps/api/src/jm/tail-frame.ts')
const { JmError } = await import('../../../apps/api/src/jm/errors.ts')
type Plan = Parameters<typeof buildPlan>[0]
type Input = { segmentIndex: number; active: string | null; confirmed: string | null; tail: string | null }

const scope = {
  workspaceId: 'space-a',
  projectId: 'project-a',
  ownerNamespace: 'namespace-a',
  workbench: 'jm',
} as const
const context = { scope, userId: 'actor-a' }
const timestamp = '2026-12-01T00:00:00Z'
const dimensions = { width: 720, height: 1280 }
const digest = 'a'.repeat(64)

// 同内容换版，确保仅凭文件摘要不能复用旧版尾帧。
function tailState(version: string | null): JmTailFrameState | null {
  if (version === null) return null
  const source: JmFirstSegmentSource = {
    ...dimensions,
    platformVersionId: version,
    sha256: digest,
    byteSize: 8192,
    contentType: 'video/mp4',
    holderId: 'source-holder',
    fileName: 'first.mp4',
    boundAt: timestamp,
  }
  const policyFingerprint = tailFramePolicyFingerprint({
    scope: { ...scope, userId: context.userId },
    source,
  })
  return {
    source,
    history: [],
    invalidatedAt: null,
    invalidationReason: null,
    cache: {
      ...dimensions,
      sourceVersionId: version,
      sourceSha256: digest,
      platformVersionId: 'tail-a',
      imageSha256: 'b'.repeat(64),
      contentType: 'image/png',
      byteSize: 1024,
      extractedAt: timestamp,
      holderId: 'tail-holder',
      executionId: 'frame-a',
      actualPts: 149,
      actualTimeBaseNumerator: 1,
      actualTimeBaseDenominator: 30,
      policyVersion: 1,
      policyFingerprint,
    },
  }
}

function requestFixture({ segmentIndex, active, confirmed, tail }: Input) {
  const fixture: Partial<Plan['task']> = {
    ...scope,
    id: 'task-a',
    kind: 'narration',
    modelParameters: {},
    tailFrameState: tailState(tail),
    segments: [
      { index: 1, duration: 5, prompt_override: '合成开场' },
      { index: 2, duration: 7, prompt_override: '合成收尾' },
    ],
  }
  const task = fixture as Plan['task']
  const position = segmentPosition(task, segmentIndex)
  const base = { ...scope, taskId: task.id, segmentIndex: 0, createdAt: timestamp, updatedAt: timestamp }
  const versions =
    active === null
      ? []
      : [
          {
            ...base,
            createdByUserId: context.userId,
            fileName: 'first.mp4',
            contentType: 'video/mp4',
            byteSize: 8192,
            holderId: 'source-holder',
            uploadId: 'upload-a',
            id: active,
            isActive: true,
            platformVersionId: active,
            sha256: digest,
            versionNumber: 1,
          },
        ]
  const store: Pick<
    Plan['deps']['store'],
    'segmentReviewsForTask' | 'segmentConfirmationsForTask' | 'taskReferences'
  > = {
    segmentReviewsForTask: async () => [],
    segmentConfirmationsForTask: async () =>
      confirmed === null
        ? []
        : [
            {
              ...base,
              id: 'confirmation-a',
              confirmedByUserId: context.userId,
              versionId: confirmed,
              confirmedAt: timestamp,
            },
          ],
    taskReferences: async () => [],
  }
  const media = {
    person: { platformVersionId: 'person-v2', contentType: 'image/png', sha256: 'c'.repeat(64) },
    voice: { platformVersionId: 'voice-v3', contentType: 'audio/wav', sha256: 'd'.repeat(64) },
  } as Plan['media']
  return { task, position, media, versions, store }
}
await runAdapter(async (input: Input) => {
  const { task, position, media, versions, store } = requestFixture(input)
  const { segmentIndex } = input
  try {
    const { resolution, mode, durationSec, aspectRatio, references } = await buildPlan({
      task,
      context,
      segmentIndex,
      position,
      segment: task.segments[position]!,
      versions,
      media,
      deps: { store } as Plan['deps'],
    })
    return {
      resolution,
      mode,
      durationSec,
      aspectRatio,
      refs: references.map((ref) => [ref.label, ref.platformVersionId]),
    }
  } catch (error) {
    if (
      error instanceof JmError &&
      ['JM_SEGMENT_REVIEW_REQUIRED', 'JM_TAIL_FRAME_REQUIRED', 'JM_GENERATION_REFERENCE_INVALID'].includes(
        error.code,
      )
    )
      return { error: error.code }
    throw error
  }
})
