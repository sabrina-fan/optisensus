import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { runAdapter } from '../adapter.mts'
import {
  listCreationStyles,
  pairBatchFiles,
  resolveCreationPlan,
} from '../../../apps/api/src/books/creation.ts'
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
import type { CreationContext } from '../../../apps/api/src/book-creation-planner.ts'
import type { CreationBatchBody } from '../../../apps/api/src/books/creation-api.ts'

const { creationBatchRetryOperation } =
  await import('../../../apps/api/src/book-creation-batch-operations.ts')
const { preplanBatch } = await import('../../../apps/api/src/book-creation-batch-preplan.ts')

type Pair = PairingInput & { inspect?: 'admission' }
type Publication = Record<string, number>
type Batch = {
  batchId: string
  items: Record<string, unknown>[]
  legacyStyleIds?: string[]
  publications?: Publication[]
}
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

// 目录只在输入边界注入。旧样例使用当时明确的 STY 清单，不能裁掉当前排名里的候选。
function legacyStyles(ids: readonly string[]) {
  const byId = new Map(listCreationStyles().map((style) => [style.id, style]))
  return ids.map((id) => {
    const style = byId.get(id)
    assert(style, '缺少兼容风格 ' + id)
    return style
  })
}

function publishedRows(libraries: Publication) {
  const rows = Object.entries(libraries).flatMap(([library, count]) =>
    Array.from({ length: count }, (_, i) => {
      const key = library.toUpperCase() + '-' + String(i + 1).padStart(2, '0')
      const digest = createHash('sha256').update(key).digest('hex')
      const attachments = library === 'local' ? { guide: [digest] } : { source: [digest] }
      return {
        sourceKey: key,
        title: '合成 ' + key,
        payload: { kind: 'style', library, family: '漫画', note: '合成', attachments },
      }
    }),
  )
  const first = rows[0]
  if (!first) return rows
  // 重复来源以及不具备图书创作资格的 HUB 均不应进入排名。
  return [...rows, first, { ...first, sourceKey: 'HUB-01', payload: { ...first.payload, library: 'hub' } }]
}

async function publishedPlans(batch: CreationBatchBody, publications: Publication[]) {
  const drafts = batch.items.map(({ draftId: id }) => ({
    id,
    title: '合成',
    script: '合成',
    tags: [],
    adaptation: '',
    exports: [],
  }))
  let rows: ReturnType<typeof publishedRows> = []
  // 仅替代合成空间的持久化读取。授权目录投影、批次历史和风格排名均走正式执行路径。
  const context = {
    bookId: '0123456789abcdef',
    scope: { workspaceId: 'qa', ownerNamespace: 'qa', workbench: 'cy', userId: 'qa' },
    loaded: { state: { drafts } },
    store: { listRuns: () => [] },
    runtime: {
      bundles: { sharedCyStyles: () => rows },
      gallery: { store: () => ({ listEntries: () => [] }) },
      templates: { store: () => ({ list: () => [] }) },
      draftIndex: (_state: unknown, id: string) => drafts.findIndex((draft) => draft.id === id),
    },
  } as unknown as CreationContext
  const history = []
  for (const publication of publications) {
    rows = publishedRows(publication)
    const { items } = await preplanBatch(context, batch)
    history.push(
      items.map(({ draftId, plan }) => {
        assert(plan.ranking)
        const ids = plan.ranking.map(({ styleId }) => styleId)
        const digest = createHash('sha256').update(ids.toSorted().join('\n')).digest('hex')
        return [
          draftId,
          plan.batchIndex,
          plan.mode,
          ids.length,
          new Set(ids).size,
          digest,
          ids.indexOf(plan.styleId) + 1,
        ]
      }),
    )
  }
  return history
}

function plans({ publications, legacyStyleIds, ...input }: Batch) {
  const batch = parseCreationBatchBody(input)
  if (publications) return publishedPlans(batch, publications)
  const catalog = legacyStyleIds ? { styles: legacyStyles(legacyStyleIds) } : {}
  return batch.items.map(({ draftId, request }) => {
    const plan = resolveCreationPlan({ request, seedSource: draftId, ...catalog })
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
    removedRunIds: () => Promise.resolve(new Set<string>()),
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
    return await plans(input)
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
