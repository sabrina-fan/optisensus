import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { LibraryApiHarness } from './library-http-setup.mts'
import type { LibraryJobView } from './library-http-client.mts'
import {
  assertFailure,
  cancelLibrary,
  commitLibrary,
  listLibrary,
  prepareLibrary,
  prepareLibraryOk,
  uploadNewVideo,
  type LibraryActor,
  type LibraryFixture,
} from './library-http-fixtures.mts'
import { makeMp4 } from './library-media-fixtures.mts'

const BOOK_CONCURRENT = '8888888888888888'
const BOOK_CRASH = '9999999999999999'

function sceneBody(bookId: string): Record<string, unknown> {
  return {
    bookId,
    fps: 30,
    batchId: 'concurrent-batch',
    scenes: [{ kind: 'book', text: '翻页', from: 0, to: 30 }],
  }
}

function jobFromPrepare(response: { status: number; body: unknown; text: string }): LibraryJobView {
  assert.equal(response.status, 201, `并发选镜应创建任务: ${response.text}`)
  const body = response.body as { status: string; job: LibraryJobView }
  assert.equal(body.status, 'ok')
  return body.job
}

export async function verifyConcurrentPrepare(
  ctx: PermissionContext,
  fixture: LibraryFixture,
): Promise<void> {
  const actor: LibraryActor = { target: fixture.target, cookie: fixture.group.account.cookie }
  const flipA = await uploadNewVideo(ctx, actor, {
    bytes: makeMp4({ tag: 'ConcurrentA' }),
    relativePath: `按书/${BOOK_CONCURRENT}/翻书/翻页-A.mp4`,
    category: 'flip',
    bookId: BOOK_CONCURRENT,
  })
  const flipB = await uploadNewVideo(ctx, actor, {
    bytes: makeMp4({ tag: 'ConcurrentB' }),
    relativePath: `按书/${BOOK_CONCURRENT}/翻书/B.mp4`,
    category: 'flip',
    bookId: BOOK_CONCURRENT,
  })
  const body = sceneBody(BOOK_CONCURRENT)
  const responses = await Promise.all([prepareLibrary(ctx, actor, body), prepareLibrary(ctx, actor, body)])
  const jobs = responses.map(jobFromPrepare)
  const chosen = jobs.map((job) => job.shots[0]?.itemId)
  assert.equal(
    jobs.every((job) => job.shots.length === 1),
    true,
  )
  assert.equal(new Set(chosen).size, 2, '并发选镜必须原子占用，两个任务不得选中同一素材')
  assert.deepEqual(new Set(chosen), new Set([flipA.id, flipB.id]))
  const commits = await Promise.all(jobs.map((job) => commitLibrary(ctx, actor, job.id)))
  for (const response of commits) {
    assert.equal(response.status, 200, `并发提交应成功: ${response.text}`)
    assert.equal((response.body as { job: { status: string } }).job.status, 'committed')
  }
}

async function waitForLeaseExpiry(ms: number): Promise<void> {
  await new Promise<void>((resolveWait) => {
    setTimeout(resolveWait, ms)
  })
}

export async function verifyCrashRecovery(
  ctx: PermissionContext,
  harness: LibraryApiHarness,
  fixture: LibraryFixture,
): Promise<PermissionContext> {
  let current = await harness.restart({ leaseMs: 500 })
  const actor: LibraryActor = { target: fixture.target, cookie: fixture.group.account.cookie }
  const flipA = await uploadNewVideo(current, actor, {
    bytes: makeMp4({ tag: 'CrashA' }),
    relativePath: `按书/${BOOK_CRASH}/翻书/翻页-A.mp4`,
    category: 'flip',
    bookId: BOOK_CRASH,
  })
  const pageP = await uploadNewVideo(current, actor, {
    bytes: makeMp4({ tag: 'CrashP' }),
    relativePath: `按书/${BOOK_CRASH}/内页/P.mp4`,
    category: 'page',
    bookId: BOOK_CRASH,
  })
  const job = await prepareLibraryOk(current, actor, sceneBody(BOOK_CRASH))
  assert.equal(job.shots[0]!.itemId, flipA.id)
  const leaseSpan = Date.parse(job.leaseExpiresAt) - Date.parse(job.createdAt)
  assert.ok(Math.abs(leaseSpan - 500) <= 50, `租约时长应按配置生效: ${leaseSpan}ms`)
  current = await harness.restart({ leaseMs: 500 })
  const itemsAfterRestart = await listLibrary(current, actor)
  assert.ok(
    itemsAfterRestart.some((item) => item.id === flipA.id),
    '重启后素材应保留',
  )
  assert.ok(
    itemsAfterRestart.some((item) => item.id === pageP.id),
    '重启后素材应保留',
  )
  await waitForLeaseExpiry(650)
  assertFailure(await commitLibrary(current, actor, job.id), {
    status: 409,
    code: 'LIBRARY_RESERVATION_EXPIRED',
  })
  const recovered = await prepareLibraryOk(current, actor, sceneBody(BOOK_CRASH))
  assert.equal(recovered.shots[0]!.itemId, flipA.id, '崩溃租约过期后占用应恢复为可复用')
  assert.equal((await cancelLibrary(current, actor, recovered.id)).status, 200)
  return harness.restart({ leaseMs: 30_000 })
}
