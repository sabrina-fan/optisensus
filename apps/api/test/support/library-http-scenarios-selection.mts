import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { LibraryItemView, LibraryJobView } from './library-http-client.mts'
import {
  assertFailure,
  cancelLibrary,
  cancelLibraryOk,
  commitLibrary,
  commitLibraryOk,
  deleteLibrary,
  listLibrary,
  prepareLibrary,
  prepareLibraryOk,
  uploadNewVideo,
  type LibraryActor,
  type LibraryFixture,
} from './library-http-fixtures.mts'
import { corruptVideo, makeMp4, makePng } from './library-media-fixtures.mts'

const BOOK_REUSE = '1111111111111111'
const BOOK_FALLBACK = '2222222222222222'
const BOOK_AVOID = '3333333333333333'
const BOOK_DEDUP = '4444444444444444'
const BOOK_FILTER = '5555555555555555'
const BOOK_OTHER = '6666666666666666'

function flipScene(bookId: string, from = 0, to = 30): Record<string, unknown> {
  return {
    bookId,
    fps: 30,
    scenes: [{ kind: 'book', text: '翻页', from, to }],
    batchId: '',
  }
}

type BookUpload = {
  bookId: string
  path: string
  bytes: Buffer
  category?: string
  purpose?: string
}

function uploadForBook(
  ctx: PermissionContext,
  actor: LibraryActor,
  input: BookUpload,
): Promise<LibraryItemView> {
  return uploadNewVideo(ctx, actor, {
    bytes: input.bytes,
    relativePath: input.path,
    category: input.category ?? 'flip',
    purpose: input.purpose ?? 'footage',
    bookId: input.bookId,
  })
}

async function cancelOk(ctx: PermissionContext, actor: LibraryActor, jobs: LibraryJobView[]): Promise<void> {
  for (const job of jobs) await cancelLibraryOk(ctx, actor, job.id)
}

async function verifySingleReuse(ctx: PermissionContext, actor: LibraryActor): Promise<void> {
  const flip = await uploadForBook(ctx, actor, {
    bookId: BOOK_REUSE,
    path: `按书/${BOOK_REUSE}/翻书/翻页.mp4`,
    bytes: makeMp4({ tag: 'ReuseFlip' }),
  })
  await uploadForBook(ctx, actor, {
    bookId: BOOK_REUSE,
    path: `按书/${BOOK_REUSE}/翻书/损坏.mp4`,
    bytes: corruptVideo(),
  })
  await uploadForBook(ctx, actor, {
    bookId: BOOK_REUSE,
    path: `按书/${BOOK_REUSE}/翻书/小尺寸.mp4`,
    bytes: makeMp4({ tag: 'Small', width: 200, height: 300 }),
  })
  await uploadForBook(ctx, actor, {
    bookId: BOOK_REUSE,
    path: `按书/${BOOK_REUSE}/翻书/过短.mp4`,
    bytes: makeMp4({ tag: 'Short', durationMs: 400 }),
  })
  const first = await prepareLibraryOk(ctx, actor, flipScene(BOOK_REUSE))
  const second = await prepareLibraryOk(ctx, actor, flipScene(BOOK_REUSE))
  assert.equal(first.shots.length, 1)
  assert.equal(first.shots[0]!.itemId, flip.id)
  assert.equal(second.shots[0]!.itemId, flip.id, '仅剩一条有效素材时应复用')
  assert.notEqual(second.id, first.id)
  await cancelOk(ctx, actor, [first, second])
  const items = await listLibrary(ctx, actor)
  assert.equal(items.filter((item) => item.bookId === BOOK_REUSE).length, 4)
  assert.equal(items.find((item) => item.id === flip.id)?.corrupt, false)
}

async function verifyFallbackAndRelease(
  ctx: PermissionContext,
  actor: LibraryActor,
  flipA: LibraryItemView,
  pageP: LibraryItemView,
): Promise<void> {
  const job1 = await prepareLibraryOk(ctx, actor, flipScene(BOOK_FALLBACK))
  assert.equal(job1.shots[0]!.itemId, flipA.id, '翻书应优先')
  assert.equal(job1.shots[0]!.tag, 'flip')
  assert.equal(job1.shots[0]!.durationFrames, 30)
  assert.equal(job1.shots[0]!.intro, true)
  const job2 = await prepareLibraryOk(ctx, actor, flipScene(BOOK_FALLBACK))
  assert.equal(job2.shots[0]!.itemId, pageP.id, '翻书被占用时应回退内页')
  assert.equal(job2.shots[0]!.tag, 'page')
  await cancelLibraryOk(ctx, actor, job1.id)
  const job3 = await prepareLibraryOk(ctx, actor, flipScene(BOOK_FALLBACK))
  assert.equal(job3.shots[0]!.itemId, flipA.id, '取消释放后应恢复翻书优先')
  await cancelOk(ctx, actor, [job2, job3])
}

async function verifyHistoryAvoidsPrevious(
  ctx: PermissionContext,
  actor: LibraryActor,
  flipA: LibraryItemView,
  flipB: LibraryItemView,
): Promise<void> {
  const job4 = await prepareLibraryOk(ctx, actor, flipScene(BOOK_FALLBACK, 30, 60))
  assert.equal(job4.shots[0]!.itemId, flipA.id)
  assert.equal(job4.shots[0]!.intro, true)
  const late = await prepareLibraryOk(ctx, actor, flipScene(BOOK_FALLBACK, 150, 180))
  assert.equal(late.shots[0]!.itemId, flipB.id, '占用中的翻书素材应避让')
  assert.equal(late.shots[0]!.intro, false)
  await cancelLibraryOk(ctx, actor, late.id)
  await commitLibraryOk(ctx, actor, job4.id)
  const job5 = await prepareLibraryOk(ctx, actor, flipScene(BOOK_FALLBACK, 30, 60))
  assert.equal(job5.shots[0]!.itemId, flipB.id, '提交后下一轮应避开历史素材')
  await cancelLibraryOk(ctx, actor, job5.id)
}

async function verifyFallbackScenario(ctx: PermissionContext, actor: LibraryActor): Promise<void> {
  const flipA = await uploadForBook(ctx, actor, {
    bookId: BOOK_FALLBACK,
    path: `按书/${BOOK_FALLBACK}/翻书/翻页-A.mp4`,
    bytes: makeMp4({ tag: 'FallbackA' }),
  })
  const pageP = await uploadForBook(ctx, actor, {
    bookId: BOOK_FALLBACK,
    path: `按书/${BOOK_FALLBACK}/内页/内页-P.mp4`,
    bytes: makeMp4({ tag: 'FallbackPage' }),
    category: 'page',
  })
  await verifyFallbackAndRelease(ctx, actor, flipA, pageP)
  const flipB = await uploadForBook(ctx, actor, {
    bookId: BOOK_FALLBACK,
    path: `按书/${BOOK_FALLBACK}/翻书/B.mp4`,
    bytes: makeMp4({ tag: 'FallbackB' }),
  })
  await verifyHistoryAvoidsPrevious(ctx, actor, flipA, flipB)
}

async function verifyBusyAvoidanceScenario(ctx: PermissionContext, actor: LibraryActor): Promise<void> {
  const flipA = await uploadForBook(ctx, actor, {
    bookId: BOOK_AVOID,
    path: `按书/${BOOK_AVOID}/翻书/翻页-A.mp4`,
    bytes: makeMp4({ tag: 'AvoidA' }),
  })
  const flipB = await uploadForBook(ctx, actor, {
    bookId: BOOK_AVOID,
    path: `按书/${BOOK_AVOID}/翻书/B.mp4`,
    bytes: makeMp4({ tag: 'AvoidB' }),
  })
  const job1 = await prepareLibraryOk(ctx, actor, flipScene(BOOK_AVOID))
  assert.equal(job1.shots[0]!.itemId, flipA.id)
  const job2 = await prepareLibraryOk(ctx, actor, flipScene(BOOK_AVOID))
  assert.equal(job2.shots[0]!.itemId, flipB.id, '多个有效素材时应避让已占用素材')
  await cancelLibraryOk(ctx, actor, job1.id)
  const job3 = await prepareLibraryOk(ctx, actor, flipScene(BOOK_AVOID))
  assert.equal(job3.shots[0]!.itemId, flipA.id, '取消后占用释放且继续避让另一待提交任务')
  await cancelOk(ctx, actor, [job2, job3])
}

async function verifyDuplicateScenario(ctx: PermissionContext, actor: LibraryActor): Promise<void> {
  const duplicateBytes = makeMp4({ tag: 'Duplicate' })
  const flipT = await uploadForBook(ctx, actor, {
    bookId: BOOK_DEDUP,
    path: `按书/${BOOK_DEDUP}/翻书/重复.mp4`,
    bytes: duplicateBytes,
    category: 'flip',
  })
  const pageT = await uploadForBook(ctx, actor, {
    bookId: BOOK_DEDUP,
    path: `按书/${BOOK_DEDUP}/内页/重复.mp4`,
    bytes: duplicateBytes,
    category: 'page',
  })
  const flipU = await uploadForBook(ctx, actor, {
    bookId: BOOK_DEDUP,
    path: `按书/${BOOK_DEDUP}/翻书/另一条.mp4`,
    bytes: makeMp4({ tag: 'OtherTake' }),
    category: 'flip',
  })
  await uploadForBook(ctx, actor, {
    bookId: BOOK_DEDUP,
    path: `按书/${BOOK_DEDUP}/封面/图.png`,
    bytes: makePng(1080, 1920),
    category: 'cover',
  })
  const body = {
    bookId: BOOK_DEDUP,
    fps: 30,
    batchId: '',
    scenes: [0, 30, 60].map((from) => ({ kind: 'book', text: '翻页', from, to: from + 30 })),
  }
  const job = await prepareLibraryOk(ctx, actor, body)
  assert.equal(job.shots.length, 2, '同文件跨分类不得重复占用多个镜头')
  const chosen = new Set(job.shots.map((shot) => shot.itemId))
  assert.equal(chosen.size, 2)
  assert.ok(job.shots.every((shot) => shot.durationFrames === 30))
  assert.ok(!(chosen.has(flipT.id) && chosen.has(pageT.id)), '同一摘要的两个分类不得同时入片')
  assert.ok([...chosen].every((id) => [flipT.id, pageT.id, flipU.id].includes(id)))
  await cancelLibraryOk(ctx, actor, job.id)
}

async function assertEmptySelection(
  ctx: PermissionContext,
  actor: LibraryActor,
  bookId: string,
): Promise<void> {
  const response = await prepareLibrary(ctx, actor, flipScene(bookId))
  assert.equal(response.status, 200, `空选镜响应异常: ${response.text}`)
  const body = response.body as { status: string; job: null; shots: unknown[] }
  assert.equal(body.status, 'ok')
  assert.equal(body.job, null)
  assert.deepEqual(body.shots, [])
}

async function verifyFilterScenario(ctx: PermissionContext, actor: LibraryActor): Promise<void> {
  const globalFlip = await uploadNewVideo(ctx, actor, {
    bytes: makeMp4({ tag: 'GlobalFlip' }),
    relativePath: '全局/翻页.mp4',
    category: 'flip',
    purpose: 'footage',
  })
  await uploadForBook(ctx, actor, {
    bookId: BOOK_FILTER,
    path: `按书/${BOOK_FILTER}/素材/素材.mp4`,
    bytes: makeMp4({ tag: 'MaterialOnly' }),
    category: 'flip',
    purpose: 'material',
  })
  const otherBook = await uploadForBook(ctx, actor, {
    bookId: BOOK_OTHER,
    path: `按书/${BOOK_OTHER}/翻书/其他书.mp4`,
    bytes: makeMp4({ tag: 'OtherBook' }),
  })
  const filtered = await prepareLibraryOk(ctx, actor, flipScene(BOOK_FILTER))
  assert.equal(filtered.shots[0]!.itemId, globalFlip.id, '只匹配全局与当前书，且忽略非 footage 用途')
  await cancelLibraryOk(ctx, actor, filtered.id)
  const deleted = await deleteLibrary(ctx, actor, globalFlip.id)
  assert.equal(deleted.status, 200)
  await assertEmptySelection(ctx, actor, BOOK_FILTER)
  const other = await prepareLibraryOk(ctx, actor, flipScene(BOOK_OTHER))
  assert.equal(other.shots[0]!.itemId, otherBook.id)
  await cancelLibraryOk(ctx, actor, other.id)
}

export async function verifySelectionScenarios(
  ctx: PermissionContext,
  fixture: LibraryFixture,
): Promise<void> {
  const actor = { target: fixture.target, cookie: fixture.group.account.cookie }
  await verifySingleReuse(ctx, actor)
  await verifyFallbackScenario(ctx, actor)
  await verifyBusyAvoidanceScenario(ctx, actor)
  await verifyDuplicateScenario(ctx, actor)
  await verifyFilterScenario(ctx, actor)
}

export async function verifierCancelGuard(ctx: PermissionContext, fixture: LibraryFixture): Promise<void> {
  const actor = { target: fixture.target, cookie: fixture.group.account.cookie }
  const bookId = '7777777777777777'
  const item = await uploadForBook(ctx, actor, {
    bookId,
    path: '翻书/守卫.mp4',
    bytes: makeMp4({ tag: 'Guard' }),
  })
  const job = await prepareLibraryOk(ctx, actor, flipScene(bookId))
  assert.equal(job.shots[0]!.itemId, item.id)
  const cancelled = await cancelLibrary(ctx, actor, job.id)
  assert.equal(cancelled.status, 200)
  const again = await cancelLibrary(ctx, actor, job.id)
  assert.equal(again.status, 200, '重复取消应幂等')
  assertFailure(await commitLibrary(ctx, actor, job.id), {
    status: 409,
    code: 'LIBRARY_JOB_STATE_CONFLICT',
  })
}
