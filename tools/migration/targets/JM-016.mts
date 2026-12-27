import { runAdapter } from '../adapter.mts'

const { parseDeleteTaskBody, parseRestoreTaskBody, parsePurgeTaskBody, parseJm } =
  await import('../../../apps/api/src/jm/policy.ts')
const { JmError } = await import('../../../apps/api/src/jm/errors.ts')
const { taskDeleteBusy } = await import('../../../apps/api/src/jm-store-recycle-shared.ts')
const { collectPurgeHolds } = await import('../../../apps/api/src/jm-store-recycle-purge.ts')

const parsers = { delete: parseDeleteTaskBody, restore: parseRestoreTaskBody, purge: parsePurgeTaskBody }
const scope = {
  workspaceId: 'space',
  ownerNamespace: 'owner',
  projectId: 'project',
  workbench: 'jm',
} as const
type Input =
  | { op: keyof typeof parsers; body: unknown }
  | { segments: { status: string }[] }
  | {
      taskId: string
      media: [string, string][]
      outbox: [string, string, string][]
    }

// 只提供已限定作用域的合成查询行，不实现查询、写入或引用筛选。
const empty = { findFirst: () => null, findMany: () => [] }
await runAdapter(async (input: Input) => {
  if ('op' in input) {
    const parsed = parsers[input.op](input.body)
    try {
      return parseJm(parsed)
    } catch (error) {
      if (
        !(error instanceof JmError) ||
        !['INVALID_JM_INPUT', 'JM_DELETE_CONFIRM_REQUIRED'].includes(error.code)
      )
        throw error
      return { error: error.code, ...(error.reason === 'identity_tampering' ? { tampered: true } : {}) }
    }
  }
  if ('segments' in input) {
    const idle = {
      jmTranscription: empty,
      jmTaskBenchmark: empty,
      jmSegmentUpload: empty,
      jmSegmentReview: empty,
    }
    return taskDeleteBusy(idle as unknown as Parameters<typeof taskDeleteBusy>[0], 'task1', scope, input)
  }
  const rows = {
    jmTask: empty,
    jmTaskBenchmark: empty,
    jmFinalComposition: empty,
    jmTaskReference: empty,
    jmSegmentVersion: empty,
    jmWardrobeExtraction: empty,
    jmTaskMedia: {
      findMany: () => input.media.map(([platformVersionId, holderId]) => ({ platformVersionId, holderId })),
    },
    jmHoldOutbox: {
      findMany: () =>
        input.outbox.map(([id, platformVersionId, holderId]) => ({
          id,
          platformVersionId,
          holderId,
          status: 'pending',
        })),
    },
  }
  const { holds, outboxIds } = await collectPurgeHolds(
    rows as unknown as Parameters<typeof collectPurgeHolds>[0],
    input.taskId,
    scope,
  )
  return {
    holds: holds
      .map(({ versionId, holderId }) => [versionId, holderId] as const)
      .sort(([a, x], [b, y]) => a.localeCompare(b, 'en') || x.localeCompare(y, 'en')),
    outboxIds: outboxIds.sort((a, b) => a.localeCompare(b, 'en')),
  }
})
