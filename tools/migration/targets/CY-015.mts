import { runAdapter } from '../adapter.mts'
import { pairBatchFiles, resolveCreationPlan } from '../../../apps/api/src/books/creation.ts'
import {
  parseCreationBatchBody,
  parseCreationPairBody,
  assertCreationPairTargets,
  type CreationBatchRetryBody,
} from '../../../apps/api/src/books/creation-api.ts'
import type { PairingInput } from '../../../apps/api/src/books/batch-pairing.ts'
import {
  emptySummary,
  type BatchItemRecord,
  type CreationBatchPatch,
} from '../../../apps/api/src/books/creation-batch-types.ts'
import { BookError } from '../../../apps/api/src/books/errors.ts'
import type { BookStudioRuntime } from '../../../apps/api/src/book-studio-runtime.ts'

const { creationBatchRetryOperation } =
  await import('../../../apps/api/src/book-creation-batch-operations.ts')

type Pair = PairingInput & { inspect?: 'admission' }
type Batch = { batchId: string; items: Record<string, unknown>[] }
type Retry = {
  retry: CreationBatchRetryBody
  items: (Pick<BatchItemRecord, 'index' | 'status' | 'attempts' | 'styleId'> & Partial<BatchItemRecord>)[]
}

function pairing({ inspect, ...files }: Pair) {
  const parsed = parseCreationPairBody(files)
  const result = pairBatchFiles(parsed)
  assertCreationPairTargets(parsed, result)
  if (inspect === 'admission')
    return {
      accepted: result.counts.accepted,
      rejected: result.rejected.map((r) => [r.id, r.reason]),
      last: result.rows.at(-1)?.audioId,
    }
  return result.rows.map((row) => [row.audioId, row.script.fileId, row.insert.fileId])
}

function plans(input: Batch) {
  const batch = parseCreationBatchBody(input)
  return batch.items.map(({ draftId, request }) => {
    const plan = resolveCreationPlan({ request, seedSource: draftId })
    const ranking = plan.ranking?.map((entry) => entry.styleId)
    return ranking
      ? [draftId, plan.batchIndex, plan.mode, new Set(ranking).size, ranking.indexOf(plan.styleId) + 1]
      : [draftId, plan.batchIndex, plan.styleId]
  })
}

// 仅提供合成作用域和内存读写。补交筛选、调度、失败处理和汇总均走业务入口。
function retryFixture(input: Retry) {
  const now = new Date(0)
  const scope = { workspaceId: 'qa', ownerNamespace: 'qa', workbench: 'cy', userId: 'qa' }
  const bookId = '0123456789abcdef'
  const batch = {
    ...scope,
    id: 'batch',
    bookId,
    status: 'partial',
    version: 1,
    createdAt: now,
    updatedAt: now,
    enroll: true,
    summary: emptySummary(input.items.length, now.toISOString()),
    items: input.items.map((item) => ({
      draftId: String(item.index),
      mode: 'pick',
      runId: null,
      errorCode: null,
      enroll: null,
      exportId: null,
      ...item,
    })),
  }
  const store = {
    findBatch: () => structuredClone(batch),
    updateBatch: (
      _scope: unknown,
      _book: string,
      _id: string,
      version: number,
      patch: CreationBatchPatch,
    ) => {
      Object.assign(batch, patch, { version: version + 1 })
      return structuredClone(batch)
    },
    findRun: () => null,
    listRuns: () => [],
  }
  const runtime = {
    withScope: (_route: unknown, _event: string, _write: boolean, run: (s: typeof scope) => unknown) =>
      run(scope),
    requireBookId: () => {},
    database: { store: () => store },
    loaded: () => ({ state: { drafts: [] } }),
    bookView: () => ({}),
    audit: () => {},
  } as unknown as BookStudioRuntime
  return { runtime, scope, bookId, batch }
}

async function retry(input: Retry) {
  const { runtime, scope, bookId, batch } = retryFixture(input)
  // 禁止统计宿主机的创作缓存。
  const previousRoot = process.env.OPTISENSUS_CREATION_CAS_ROOT
  try {
    process.env.OPTISENSUS_CREATION_CAS_ROOT = '/dev/null'
    await creationBatchRetryOperation(
      runtime,
      { ...scope, cookieHeader: undefined },
      bookId,
      batch.id,
      input.retry,
    )
  } finally {
    if (previousRoot === undefined) delete process.env.OPTISENSUS_CREATION_CAS_ROOT
    else process.env.OPTISENSUS_CREATION_CAS_ROOT = previousRoot
  }
  const { completed, failed, enrolled, retried } = batch.summary
  return {
    status: batch.status,
    retried,
    completed,
    failed,
    enrolled,
    items: batch.items.map((item) => [
      item.index,
      item.status,
      item.attempts,
      item.styleId,
      item.exportId,
      item.enroll?.projectId ?? null,
      item.errorCode,
    ]),
  }
}

await runAdapter(async (input: Pair | Batch | Retry) => {
  try {
    if ('audios' in input) return pairing(input)
    if ('retry' in input) return await retry(input)
    return plans(input)
  } catch (error) {
    if (
      error instanceof BookError &&
      ['INVALID_BOOK_INPUT', 'BOOK_CREATION_SOURCE_UNAVAILABLE', 'BOOK_CREATION_BRIEF_INVALID'].includes(
        error.code,
      )
    )
      return { error: error.code }
    throw error
  }
})
