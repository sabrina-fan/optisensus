import { randomUUID } from 'node:crypto'
import { requireWriteAccess } from './book-creation-catalog.js'
import type { BookStudioRuntime, ServiceScope, LoadedStudio } from './book-studio-runtime.js'
import { sha256Hex } from './book-http-support.js'
import { currentVideo } from './book-studio-reference-access.js'
import { BookError } from './books/errors.js'
import type { CreationPlan } from './books/creation-types.js'
import type { StudioDraft, StudioScene } from './books/studio-types.js'
import type { LibraryItemRecord, LibraryJobRecord, LibraryScope } from './library/types.js'
import { MAX_LIBRARY_BYTES } from './library/categories.js'
import { selectionPlan } from './library-http-support.js'

type Context = { runtime: BookStudioRuntime; scope: ServiceScope; bookId: string }
type Clip = NonNullable<StudioScene['footage']>

function unavailable(): never {
  throw new BookError('BOOK_CREATION_SOURCE_UNAVAILABLE', '实拍选镜已变化、失权或被占用，请重新选镜。')
}

async function project({ runtime, scope }: Context, projectId: string): Promise<LibraryScope> {
  await requireWriteAccess(runtime, scope)
  const { workspaceId, ownerNamespace, workbench } = scope
  const access = await runtime.access.store()
  if (!(await access.projectFor(workspaceId, workbench, ownerNamespace, projectId))) unavailable()
  return { workspaceId, ownerNamespace, workbench, projectId }
}

function matches(job: LibraryJobRecord, item: LibraryItemRecord) {
  return job.shots.some(
    (s) =>
      s.itemId === item.id &&
      s.category === item.category &&
      s.takeKey === item.takeKey &&
      s.versionId === item.asset.versionId,
  )
}

async function approvals(ctx: Context, projectId: string, draft: StudioDraft) {
  checkDraft(draft, projectId)
  const scope = await project(ctx, projectId)
  const store = await ctx.runtime.library.store()
  const jobs = await store.bookSelections(scope, ctx.bookId, ctx.scope.userId)
  const items = jobs.length ? await store.listItems(scope, { purpose: 'footage', bookId: ctx.bookId }) : []
  const approved = new Map<string, string>()
  for (const item of items) {
    const job = jobs.find((j) => matches(j, item))
    if (job && item.bookId === ctx.bookId && !item.corrupt && item.kind === 'video')
      approved.set(item.id, job.id)
  }
  const versions = items
    .filter((i) => approved.has(i.id))
    .map((i) => [i.id, approved.get(i.id), i.asset.versionId, i.sha256, i.category])
  const digest = sha256Hex(
    Buffer.from(
      JSON.stringify([
        ctx.scope.userId,
        projectId,
        ctx.bookId,
        draft.id,
        draft.revision,
        draft.category,
        draft.audio?.versionId,
        versions,
      ]),
    ),
  )
  return { scope, store, approved, digest, items }
}

function checkDraft(draft: StudioDraft, projectId: string) {
  if (
    !['mixed', 'live'].includes(draft.category) ||
    (draft.referenceProjectId && draft.referenceProjectId !== projectId)
  )
    unavailable()
}
export async function planFootage(ctx: Context, draft: StudioDraft, plan: CreationPlan) {
  const projectId = plan.request.footageProjectId
  if (typeof projectId !== 'string') return
  plan.footageDigest = (await approvals(ctx, projectId, draft)).digest
}

// 重试必须在锁稿和任何素材读取前核对原计划，不能按新上传的同名素材重选。
export async function preparedFootage(
  ctx: Context & { loaded: LoadedStudio },
  input: { draftId: string; plan: CreationPlan; request: { original: Record<string, unknown> } },
) {
  const { plan, request, draftId } = input
  const projectId = request.original.footageProjectId
  if (projectId !== plan.request.footageProjectId) unavailable()
  if (typeof projectId !== 'string') return undefined
  const draft = ctx.loaded.state.drafts[ctx.runtime.draftIndex(ctx.loaded.state, draftId)]!
  const selection = await approvals(ctx, projectId, draft)
  if (selection.digest !== plan.footageDigest) unavailable()
  return selection
}

function kind(text: string, index: number, last: boolean) {
  if (
    /第.{1,5}页|这一页|翻到|目录|表格|左边|右边|往[前后]翻|[上下]一页|第.{1,3}章|图文|提示词|印刷/u.test(text)
  )
    return 'page'
  if (index === 0) return 'hook'
  if (last && /拍下|下单|购买|带回家|小黄车|这本书/u.test(text)) return 'end'
  if (/这本|这套书|一本书|书里|图书|看书|书上|翻书|翻页|读完/u.test(text)) return 'book'
  return 'footage'
}

function clipOf(item: LibraryItemRecord, approvalId: string, startSeconds: number): Clip {
  return {
    itemId: item.id,
    approvalId,
    versionId: item.asset.versionId,
    sha256: item.sha256,
    byteSize: item.byteSize,
    category: item.category,
    startSeconds,
  }
}

function shotRequest(bookId: string, batchId: string, fps: number, scenes: StudioScene[]) {
  return {
    bookId,
    purpose: 'footage' as const,
    batchId,
    fps,
    scenes: scenes.map(({ from, to, text }, i) => ({
      from,
      to,
      text,
      kind: kind(text, i, i === scenes.length - 1),
    })),
  }
}
function available(
  snapshot: import('./library-store.js').SelectionPlanSnapshot,
  approved: Map<string, string>,
  items: LibraryItemRecord[],
) {
  const busy = new Set(snapshot.pending.flatMap((p) => p.shots.map((s) => s.takeKey)))
  const current = new Map(snapshot.items.map((i) => [i.id, i]))
  const candidates: LibraryItemRecord[] = []
  for (const original of items) {
    if (!approved.has(original.id)) continue
    const item = current.get(original.id)
    if (
      !item ||
      original.asset.versionId !== item.asset.versionId ||
      original.category !== item.category ||
      original.bookId !== item.bookId ||
      original.sha256 !== item.sha256
    )
      unavailable()
    if (!busy.has(item.takeKey)) candidates.push(item)
  }
  return candidates
}
export async function reserveFootage(
  ctx: Context,
  draft: StudioDraft,
  plan: CreationPlan,
  scenes: StudioScene[],
  prepared: Awaited<ReturnType<typeof preparedFootage>>,
) {
  if (!prepared) return undefined
  const { scope, store, approved, items } = prepared
  const { projectId } = scope
  for (const scene of scenes) scene.footageProjectId = projectId
  if (!approved.size) return undefined
  const batchId = plan.batchId ?? ''
  const request = shotRequest(ctx.bookId, batchId, draft.locked!.fps, scenes)
  const id = 'film_' + randomUUID()
  const selected = new Map<string, LibraryItemRecord>()
  const job = await store.reserveJob({
    id,
    scope,
    bookId: ctx.bookId,
    purpose: 'footage',
    batchId,
    createdByUserId: ctx.scope.userId,
    ownerInstanceId: 'film:' + randomUUID(),
    leaseTtlMs: 600000,
    now: new Date(),
    plan(snapshot) {
      const candidates = available(snapshot, approved, items)
      for (const item of candidates) selected.set(item.id, item)
      return selectionPlan(request, plan.seed, { ...snapshot, items: candidates })
    },
  })
  if (!job) return undefined
  for (const shot of job.shots)
    scenes[shot.scene]!.footage = clipOf(
      selected.get(shot.itemId)!,
      approved.get(shot.itemId)!,
      shot.startSeconds,
    )
  return {
    async commit() {
      if ((await store.commitJob(scope, id, new Date())).kind !== 'ok') unavailable()
    },
    async cancel() {
      await store.cancelJob(scope, id, new Date())
    },
  }
}

async function verifyClip(ctx: Context, scope: LibraryScope, clip: Clip) {
  const { runtime, bookId } = ctx
  const store = await runtime.library.store()
  const item = await store.findItem(scope, clip.itemId)
  const job = await store.selection(scope, clip.approvalId)
  if (
    !item ||
    !job ||
    job.bookId !== bookId ||
    job.createdByUserId !== ctx.scope.userId ||
    job.ownerInstanceId.startsWith('film:') ||
    job.status !== 'committed' ||
    !matches(job, item)
  )
    unavailable()
  checkItem(item, bookId, clip)
  await verifyLink(ctx, scope, item, clip)
}
function checkItem(item: LibraryItemRecord, bookId: string, clip: Clip) {
  if (
    item.bookId !== bookId ||
    item.purpose !== 'footage' ||
    item.corrupt ||
    item.kind !== 'video' ||
    item.category !== clip.category ||
    item.asset.versionId !== clip.versionId ||
    item.sha256 !== clip.sha256 ||
    item.byteSize !== clip.byteSize
  )
    unavailable()
}
async function verifyLink(ctx: Context, scope: LibraryScope, item: LibraryItemRecord, clip: Clip) {
  const { runtime } = ctx
  const link = await currentVideo(runtime, ctx.scope, {
    projectId: scope.projectId,
    assetId: item.asset.assetId,
    versionId: clip.versionId,
  }).catch(unavailable)
  if (
    link.id !== item.asset.versionLinkId ||
    link.sha256 !== clip.sha256 ||
    link.byteSize !== clip.byteSize ||
    link.contentType !== item.contentType
  )
    unavailable()
}

export async function studioFootage(ctx: Context, scenes: readonly StudioScene[], download = false) {
  const projectId = scenes[0]?.footageProjectId
  const bytes = new Map<string, Buffer>()
  if (!projectId) return bytes
  const scope = await project(ctx, projectId)
  let size = 0
  for (const scene of scenes) {
    const clip = scene.footage
    if (!clip) continue
    size += clip.byteSize
    if (scene.footageProjectId !== projectId || size > MAX_LIBRARY_BYTES || clip.byteSize <= 0) unavailable()
    await verifyClip(ctx, scope, clip)
    if (!download) continue
    const data = await downloadClip(ctx, clip)
    bytes.set(scene.id, data)
  }
  return bytes
}

async function downloadClip(ctx: Context, clip: Clip) {
  const { runtime } = ctx
  const data = await runtime.platform
    .downloadTransfer(runtime.callerOf(ctx.scope), clip.versionId, clip.byteSize)
    .catch(unavailable)
  if (data.length !== clip.byteSize || sha256Hex(data) !== clip.sha256) unavailable()
  return data
}
