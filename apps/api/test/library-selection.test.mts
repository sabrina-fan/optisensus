import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { normalizeRelativePath, mediaTypeOf } from '../src/library/path.ts'
import { probeMedia, takeKeyOf } from '../src/library/media-probe.ts'
import { choicesFor } from '../src/library/selector-rules.ts'
import { selectShots } from '../src/library/selector.ts'
import type {
  LibraryCandidate,
  LibrarySelectionScene,
  LibraryShotRecord,
  SelectionInput,
} from '../src/library/types.ts'
import { corruptVideo, makeMp4, makePng } from './support/library-media-fixtures.mts'

function candidate(
  itemId: string,
  takeKey: string,
  tags: readonly string[],
  label: string,
  category = 'flip',
): LibraryCandidate {
  return { itemId, takeKey, tags, label, lengthSeconds: 15, category, fileName: `${label}.mp4` }
}

function flipScene(from = 0, to = 30, text = '翻书 翻页'): LibrarySelectionScene {
  return { kind: 'book', text, from, to }
}

function runSelect(
  overrides: Partial<SelectionInput> & { scenes?: LibrarySelectionScene[] },
): LibraryShotRecord[] {
  const input: SelectionInput = {
    jobId: 'job-test',
    batchId: '',
    fps: 30,
    scenes: [flipScene()],
    candidates: [],
    history: [],
    pending: [],
    ...overrides,
  }
  return selectShots(input)
}

function pendingOf(jobId: string, shot: { takeKey: string; itemId: string; intro?: boolean }) {
  return {
    jobId,
    batchId: '',
    shots: [{ takeKey: shot.takeKey, itemId: shot.itemId, intro: shot.intro ?? true }],
  }
}

test('CY-002 合成视频探测尺寸与时长，损坏视频标记且 PNG 可探测', () => {
  const valid = makeMp4({ width: 1080, height: 1920, durationMs: 3200 })
  assert.deepEqual(probeMedia('video/mp4', valid), {
    corrupt: false,
    durationMs: 3200,
    width: 1080,
    height: 1920,
  })
  const short = makeMp4({ width: 400, height: 300, durationMs: 400 })
  assert.deepEqual(probeMedia('video/mp4', short), {
    corrupt: false,
    durationMs: 400,
    width: 400,
    height: 300,
  })
  assert.deepEqual(probeMedia('video/mp4', corruptVideo()), {
    corrupt: true,
    durationMs: null,
    width: null,
    height: null,
  })
  assert.deepEqual(probeMedia('image/png', makePng(640, 480)), {
    corrupt: false,
    durationMs: null,
    width: 640,
    height: 480,
  })
  assert.equal(probeMedia('image/png', Buffer.from('not-png')).corrupt, true)
  assert.equal(probeMedia('video/webm', Buffer.from('webm')).corrupt, false)
})

test('CY-002 取镜键按小端长度、首尾各 64KiB 计算', () => {
  const short = Buffer.from('synthetic-short')
  const expectedShort = createHash('sha256')
    .update(Buffer.from([short.length, 0, 0, 0, 0, 0, 0, 0]))
    .update(short)
    .digest('hex')
    .slice(0, 24)
  assert.equal(takeKeyOf(short), expectedShort)
  const long = Buffer.alloc(70_000, 0x61)
  const size = Buffer.alloc(8)
  size.writeBigUInt64LE(BigInt(long.length))
  const expectedLong = createHash('sha256')
    .update(size)
    .update(long.subarray(0, 65_536))
    .update(long.subarray(long.length - 65_536))
    .digest('hex')
    .slice(0, 24)
  assert.equal(takeKeyOf(long), expectedLong)
  assert.notEqual(takeKeyOf(long), takeKeyOf(Buffer.alloc(65_536, 0x61)))
})

test('CY-002 路径拒绝隐藏、系统与越界路径并识别支持格式', () => {
  assert.deepEqual(normalizeRelativePath('素材目录/翻书\\A.MP4'), {
    ok: true,
    path: '素材目录/翻书/A.MP4',
    fileName: 'A.MP4',
  })
  for (const path of ['.hidden/a.mp4', '素材/~temp.mp4', '素材/$temp.mp4', '素材/.git/a.mp4']) {
    const result = normalizeRelativePath(path)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.reason, 'hidden')
  }
  for (const path of ['../a.mp4', '素材/../a.mp4', '/abs/a.mp4', 'C:/a.mp4', 'a/node_modules/b.mp4', '']) {
    const result = normalizeRelativePath(path)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.reason, 'invalid')
  }
  assert.equal(mediaTypeOf('A.MP4')?.contentType, 'video/mp4')
  assert.equal(mediaTypeOf('B.MOV')?.kind, 'video')
  assert.equal(mediaTypeOf('c.webp')?.contentType, 'image/webp')
  assert.equal(mediaTypeOf('notes.txt'), undefined)
})

test('CY-002 翻书优先、占用时内页回退、单素材占用仍可复用', () => {
  assert.deepEqual(choicesFor({ kind: 'book', text: '翻书 翻页', from: 0, to: 30 }), ['flip', 'page'])
  const flipA = candidate('flip-a', 'take-a', ['flip'], '翻书 A', 'flip')
  const pageP = candidate('page-p', 'take-p', ['page'], '内页 P', 'page')
  const free = runSelect({ candidates: [flipA, pageP] })
  assert.equal(free.length, 1)
  assert.equal(free[0]!.itemId, 'flip-a')
  assert.equal(free[0]!.tag, 'flip')
  assert.equal(free[0]!.durationFrames, 30)
  const busyA = pendingOf('other-job', { takeKey: 'take-a', itemId: 'flip-a' })
  const fallback = runSelect({ candidates: [flipA, pageP], pending: [busyA] })
  assert.equal(fallback[0]!.itemId, 'page-p')
  assert.equal(fallback[0]!.tag, 'page')
  const single = runSelect({ candidates: [flipA], pending: [busyA] })
  assert.equal(single[0]!.itemId, 'flip-a')
  const released = runSelect({ candidates: [flipA, pageP], pending: [] })
  assert.equal(released[0]!.itemId, 'flip-a')
})

test('CY-002 多选避让、提交后下一轮避让历史且同批加权', () => {
  const flipA = candidate('flip-a', 'take-a', ['flip'], '翻书 A', 'flip')
  const flipB = candidate('flip-b', 'take-b', ['flip'], '翻书 B', 'flip')
  const pendingA = pendingOf('job-1', { takeKey: 'take-a', itemId: 'flip-a' })
  const avoided = runSelect({ jobId: 'job-2', candidates: [flipA, flipB], pending: [pendingA] })
  assert.equal(avoided[0]!.itemId, 'flip-b')
  const history = [{ jobId: 'old-1', batchId: 'batch-1', keys: ['take-a'], intro: ['take-a'] }]
  const afterCommit = runSelect({
    jobId: 'job-3',
    batchId: 'batch-1',
    candidates: [flipA, flipB],
    history,
  })
  assert.equal(afterCommit[0]!.itemId, 'flip-b')
  const singleHistory = runSelect({ jobId: 'job-4', candidates: [flipA], history })
  assert.equal(singleHistory[0]!.itemId, 'flip-a')
})

test('CY-002 同文件跨分类去重，三个镜头最多产出两个不同素材', () => {
  const flipT = candidate('flip-t', 'take-t', ['flip'], '翻书 同文件', 'flip')
  const pageT = candidate('page-t', 'take-t', ['page'], '内页 同文件', 'page')
  const flipU = candidate('flip-u', 'take-u', ['flip'], '翻书 另一条', 'flip')
  const scenes = [flipScene(0, 30), flipScene(30, 60), flipScene(60, 90)]
  const shots = runSelect({ scenes, candidates: [flipT, pageT, flipU] })
  assert.equal(shots.length, 2)
  assert.deepEqual(
    shots.map((shot) => shot.scene),
    [0, 1],
  )
  assert.notEqual(shots[0]!.takeKey, shots[1]!.takeKey)
  assert.ok(shots.every((shot) => shot.durationFrames === 30))
})

test('CY-002 开场与主导镜头历史优先选择未使用素材并保留起始偏移边界', () => {
  const walk = candidate('walk-a', 'take-w', ['walk', 'harness'], '牵引绳 走', 'walk')
  const buckle = candidate('buckle-a', 'take-k', ['buckle', 'harness'], '扣带 扣', 'buckle')
  const hookScene: LibrarySelectionScene = {
    kind: 'hook',
    text: '胸背带怎么扣',
    subject: 'dog',
    from: 0,
    to: 30,
  }
  assert.deepEqual(choicesFor(hookScene), ['walk', 'harness'])
  const hookShots = runSelect({ scenes: [hookScene], candidates: [walk, buckle] })
  assert.equal(hookShots[0]!.itemId, 'walk-a')
  assert.equal(hookShots[0]!.tag, 'walk')
  assert.equal(hookShots[0]!.startSeconds, 0.05)
  const actionScene: LibrarySelectionScene = { kind: 'action', text: '胸背带怎么扣', from: 0, to: 30 }
  assert.deepEqual(choicesFor(actionScene), ['buckle', 'harness'])
  const actionShots = runSelect({ scenes: [actionScene], candidates: [walk, buckle] })
  assert.equal(actionShots[0]!.itemId, 'buckle-a')
  const start = actionShots[0]!.startSeconds
  assert.ok(start >= 0.05 && start <= 0.29, `随机起始偏移应在 0.05～0.29 秒: ${start}`)
  const intro = runSelect({
    scenes: [flipScene(0, 30)],
    candidates: [candidate('flip-a', 'a', ['flip'], '翻书 A')],
  })
  assert.equal(intro[0]!.intro, true)
  const late = runSelect({
    scenes: [flipScene(150, 180)],
    candidates: [candidate('flip-a', 'a', ['flip'], '翻书 A')],
  })
  assert.equal(late[0]!.intro, false)
})

test('CY-002 多版本短镜头给短片，必要时用内页保留后续长镜头唯一翻书片', () => {
  const long = { ...candidate('long', 'long', ['flip'], '长片'), lengthSeconds: 12 }
  const scenes = [flipScene(), flipScene(30, 330)]
  for (const tag of ['page', 'flip']) {
    const short = { ...candidate('short', 'short', [tag], '短片', tag), lengthSeconds: 2 }
    for (const jobId of ['job-0', 'job-2', 'job-8', 'job-13']) {
      for (const candidates of [
        [long, short],
        [short, long],
      ]) {
        const shots = runSelect({ jobId, scenes, candidates })
        assert.deepEqual(
          shots.map((shot) => [shot.scene, shot.itemId, shot.durationFrames]),
          [
            [0, 'short', 30],
            [1, 'long', 300],
          ],
          jobId + tag,
        )
      }
    }
  }
  assert.deepEqual(
    runSelect({ scenes, candidates: [long] }).map((shot) => shot.scene),
    [0],
  )
})

test('CY-002 两个长镜头需要两个不同取镜键，跨分类副本不增加可用数量', () => {
  const first = candidate('A', 'a', ['flip'], 'A')
  const second = candidate('B', 'b', ['flip'], 'B')
  const copy = candidate('副本', 'b', ['page'], '副本', 'page')
  const short = { ...candidate('C', 'c', ['page'], 'C', 'page'), lengthSeconds: 2 }
  const shots = runSelect({
    scenes: [flipScene(), flipScene(30, 330), flipScene(330, 630)],
    candidates: [first, second, copy, short],
  })
  assert.deepEqual(
    shots.map((shot) => shot.scene),
    [0, 1, 2],
  )
  assert.equal(shots[0]!.itemId, 'C')
  assert.deepEqual(
    shots
      .slice(1)
      .map((shot) => shot.takeKey)
      .sort(),
    ['a', 'b'],
  )
})

test('CY-002 同一版本重排同分候选仍复现选镜和偏移，不同版本保留变化', () => {
  const candidates = [candidate('A', 'a', ['flip'], 'A'), candidate('B', 'b', ['flip'], 'B')]
  const openers = new Set<string>()
  for (const jobId of ['job-0', 'job-1', 'job-2', 'job-3']) {
    const shots = runSelect({ jobId, candidates })
    assert.deepEqual(runSelect({ jobId, candidates: candidates.toReversed() }), shots)
    openers.add(shots[0]!.itemId)
  }
  assert.deepEqual(openers, new Set(['A', 'B']))
})
