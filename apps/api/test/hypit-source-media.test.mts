import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { test } from 'node:test'
import { importAllowedLink, importOwnUpload, type FetchLike, type SourcePolicy } from '../src/hypit/source.ts'
import { probeMedia, compareFrameSelection } from '../src/hypit/media-probe.ts'
import { boundaries } from '../src/hypit/media-boundaries.ts'
import { framesAt } from '../src/hypit/media-frames.ts'
import { cutClip } from '../src/hypit/media-cut.ts'
import { tileFrames } from '../src/hypit/media-tile.ts'
import { fixturePath, mediaDepsForTests, tempDir } from './support/hypit-fixtures.mts'

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function expectFailure(result: {
  ok: boolean
}): asserts result is { ok: false; diagnostic: { code: string; message: string } } {
  assert.equal(result.ok, false)
}

test('本人上传来源校验：合法上传计算摘要，非法路径与超限被拒绝', () => {
  const bytes = Buffer.from('synthetic-upload-bytes')
  const policy: SourcePolicy = { allowedLinkOrigins: [], maxBytes: 1024 }
  const accepted = importOwnUpload({ fileName: 'my-upload.mp4', bytes, mimeType: 'video/mp4' }, policy)
  assert.equal(accepted.ok, true)
  if (accepted.ok) {
    assert.equal(accepted.source.kind, 'upload')
    assert.equal(accepted.source.origin, 'upload:local')
    assert.equal(accepted.source.bytes, bytes.length)
    assert.equal(accepted.source.sha256, sha256(bytes))
  }
  const traversal = importOwnUpload({ fileName: '../evil.mp4', bytes, mimeType: 'video/mp4' }, policy)
  expectFailure(traversal)
  assert.equal(traversal.diagnostic.code, 'SOURCE_PATH')
  const tooLarge = importOwnUpload(
    { fileName: 'big.mp4', bytes, mimeType: 'video/mp4' },
    { ...policy, maxBytes: 4 },
  )
  expectFailure(tooLarge)
  assert.equal(tooLarge.diagnostic.code, 'SOURCE_TOO_LARGE')
})

type MockServer = { origin: string; close(): Promise<void> }

async function startMockServer(): Promise<MockServer> {
  const body = Buffer.from('mock-video-content')
  const handler = (request: IncomingMessage, response: ServerResponse): void => {
    const url = request.url ?? '/'
    if (url === '/allowed.mp4') {
      response.writeHead(200, { 'content-type': 'video/mp4', 'content-length': String(body.length) })
      response.end(body)
      return
    }
    if (url === '/redirect.mp4') {
      response.writeHead(302, { location: '/allowed.mp4' })
      response.end()
      return
    }
    if (url === '/notes.txt') {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('not media')
      return
    }
    if (url === '/oversize.mp4') {
      const big = Buffer.alloc(100, 120)
      response.writeHead(200, { 'content-type': 'video/mp4', 'content-length': String(big.length) })
      response.end(big)
      return
    }
    if (url === '/slow.mp4') return
    response.writeHead(404)
    response.end()
  }
  const server = createServer(handler)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address !== null && typeof address === 'object')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

test('允许链接通过本机模拟下载，未授权来源与异常链接不发起请求或返回诊断', async (t) => {
  const server = await startMockServer()
  t.after(async () => server.close())
  const calls: string[] = []
  const fetchImpl: FetchLike = (input, init) => {
    calls.push(input)
    return fetch(input, init)
  }
  const policy: SourcePolicy = {
    allowedLinkOrigins: [server.origin],
    maxBytes: 64,
    timeoutMs: 200,
    fetchImpl,
  }
  const allowed = await importAllowedLink(`${server.origin}/allowed.mp4`, policy)
  assert.equal(allowed.ok, true)
  if (allowed.ok) {
    assert.equal(allowed.source.kind, 'link')
    assert.equal(allowed.source.fileName, 'allowed.mp4')
    assert.equal(allowed.source.origin, server.origin)
    assert.equal(allowed.source.bytes, 18)
    assert.equal(allowed.source.sha256, sha256(Buffer.from('mock-video-content')))
  }
  assert.equal(calls.length, 1)
  const unauthorized = await importAllowedLink('https://untrusted.example/video.mp4', policy)
  expectFailure(unauthorized)
  assert.equal(unauthorized.diagnostic.code, 'SOURCE_UNAUTHORIZED')
  const credentialed = await importAllowedLink(
    server.origin.replace('http://', 'http://user:secret@') + '/allowed.mp4',
    policy,
  )
  expectFailure(credentialed)
  assert.equal(credentialed.diagnostic.code, 'SOURCE_CREDENTIALS')
  assert.equal(calls.length, 1)
  const redirect = await importAllowedLink(`${server.origin}/redirect.mp4`, policy)
  expectFailure(redirect)
  assert.equal(redirect.diagnostic.code, 'SOURCE_REDIRECT')
  const wrongType = await importAllowedLink(`${server.origin}/notes.txt`, policy)
  expectFailure(wrongType)
  assert.equal(wrongType.diagnostic.code, 'SOURCE_TYPE')
  const tooLarge = await importAllowedLink(`${server.origin}/oversize.mp4`, policy)
  expectFailure(tooLarge)
  assert.equal(tooLarge.diagnostic.code, 'SOURCE_TOO_LARGE')
  const slower = await importAllowedLink(`${server.origin}/slow.mp4`, { ...policy, timeoutMs: 40 })
  expectFailure(slower)
  assert.equal(slower.diagnostic.code, 'SOURCE_TIMEOUT')
})

test('媒体探测、切点与 0.750 秒命中帧 19 的命令结果（画布帧 18）', async (t) => {
  const deps = mediaDepsForTests()
  const cuts = fixturePath('cuts.mp4')
  const cfr25 = fixturePath('cfr25.mp4')
  const probed = await probeMedia(cuts, deps)
  assert.equal(probed.ok, true)
  if (probed.ok) {
    assert.equal(probed.duration, 3)
    assert.equal(probed.hasVideo, true)
    assert.equal(probed.width, 480)
    assert.equal(probed.height, 270)
    assert.equal(probed.frameRate, 30)
    assert.equal(probed.hasAudio, true)
  }
  const detected = await boundaries(cuts, { rate: 30 }, deps)
  assert.equal(detected.ok, true)
  if (detected.ok) {
    assert.deepEqual(
      detected.candidates.map((entry) => entry.at),
      [1, 2],
    )
    assert.ok(detected.candidates.every((entry) => entry.score >= detected.threshold))
  }
  const selection = await compareFrameSelection(cfr25, 0.75, deps)
  assert.equal(selection.ok, true)
  if (selection.ok) {
    assert.deepEqual(selection.hypit, { frameIndex: 19, at: 0.76 })
    assert.deepEqual(selection.canvas, { frameIndex: 18, at: 0.72 })
    assert.notEqual(selection.hypit.frameIndex, selection.canvas.frameIndex)
  }
  const tmp = await tempDir(t)
  const framesDir = join(tmp, 'frames')
  const extracted = await framesAt(cfr25, 0.75, framesDir, deps)
  assert.equal(extracted.ok, true)
  if (extracted.ok) {
    assert.equal(extracted.frames[0]?.requestedAt, 0.75)
    assert.equal(extracted.frames[0]?.at, 0.76)
    assert.equal(extracted.frames[0]?.path.endsWith('frame-0_750s.jpg'), true)
    assert.equal(extracted.frameIndex, 19)
    assert.ok(existsSync(extracted.frames[0]?.path ?? ''))
  }
})

type FramesResult = Awaited<ReturnType<typeof framesAt>>
type FramesOk = Extract<FramesResult, { ok: true }>

function requireFramesOk(result: FramesResult): FramesOk {
  if (!result.ok) assert.fail(`取帧失败：${result.diagnostic.code} ${result.diagnostic.message}`)
  return result
}

function frameFilePath(result: FramesOk): string {
  const frame = result.frames[0]
  if (frame === undefined) assert.fail('取帧结果为空')
  return frame.path
}

function fileSha(path: string): string {
  return sha256(readFileSync(path))
}

test('原命令取帧按命中帧输出：0.750 与 0.760 同为帧 19，0.720 为帧 18', async (t) => {
  const deps = mediaDepsForTests()
  const cfr25 = fixturePath('cfr25.mp4')
  const tmp = await tempDir(t)
  const first = requireFramesOk(await framesAt(cfr25, 0.75, join(tmp, 'a'), deps))
  const same = requireFramesOk(await framesAt(cfr25, 0.76, join(tmp, 'b'), deps))
  const earlier = requireFramesOk(await framesAt(cfr25, 0.72, join(tmp, 'c'), deps))
  assert.equal(first.frameIndex, 19)
  assert.equal(same.frameIndex, 19)
  assert.equal(earlier.frameIndex, 18)
  const firstPath = frameFilePath(first)
  assert.equal(fileSha(firstPath), fileSha(frameFilePath(same)))
  assert.notEqual(fileSha(firstPath), fileSha(frameFilePath(earlier)))
})

test('媒体剪段与拼图输出符合基线规格', async (t) => {
  const deps = mediaDepsForTests()
  const cuts = fixturePath('cuts.mp4')
  const tmp = await tempDir(t)
  const cutPath = join(tmp, 'cut.mp4')
  const cut = await cutClip(cuts, { start: 1, end: 2 }, cutPath, deps)
  assert.equal(cut.ok, true)
  if (cut.ok) {
    assert.equal(cut.seconds, 1)
    assert.equal(cut.actualSeconds, 1)
    assert.equal(cut.hasVideo, true)
    assert.equal(cut.hasAudio, true)
    assert.deepEqual(cut.spans, [{ start: 1, end: 2 }])
  }
  const cutProbe = await probeMedia(cutPath, deps)
  assert.ok(cutProbe.ok)
  if (cutProbe.ok) {
    assert.equal(cutProbe.duration, 1)
    assert.equal(cutProbe.width, 480)
    assert.equal(cutProbe.height, 270)
    assert.equal(cutProbe.frameRate, 30)
    assert.equal(cutProbe.hasAudio, true)
  }
  const tilePath = join(tmp, 'tile.jpg')
  const tile = await tileFrames(cuts, { times: [0.4, 1.4, 2.4], columns: 3, cellWidth: 300 }, tilePath, deps)
  assert.equal(tile.ok, true)
  if (tile.ok) {
    assert.equal(tile.columns, 3)
    assert.equal(tile.rows, 1)
    assert.equal(tile.cellWidth, 300)
    assert.deepEqual(
      tile.frames.map((entry) => entry.at),
      [0.4, 1.4, 2.4],
    )
    assert.ok(existsSync(tilePath))
  }
})

test('媒体越界、缺依赖、超时与命令失败返回诊断且不发布残片', async (t) => {
  const deps = mediaDepsForTests()
  const cuts = fixturePath('cuts.mp4')
  const tmp = await tempDir(t)
  const output = join(tmp, 'out.mp4')
  const outOfRange = await cutClip(cuts, { start: 2.5, end: 3.5 }, output, deps)
  expectFailure(outOfRange)
  assert.equal(outOfRange.diagnostic.code, 'MEDIA_OUT_OF_RANGE')
  assert.equal(existsSync(output), false)
  const missing = await probeMedia(cuts, mediaDepsForTests({ ffprobePath: '/nonexistent/hypit-ffprobe' }))
  expectFailure(missing)
  assert.equal(missing.diagnostic.code, 'DEPENDENCY_MISSING')
  const timeout = await probeMedia(cuts, mediaDepsForTests({ timeoutMs: 1 }))
  expectFailure(timeout)
  assert.equal(timeout.diagnostic.code, 'MEDIA_TIMEOUT')
  const framesDir = join(tmp, 'frames')
  const failedFrame = await framesAt(
    cuts,
    0.5,
    framesDir,
    mediaDepsForTests({ ffmpegPath: '/nonexistent/hypit-ffmpeg' }),
  )
  expectFailure(failedFrame)
  assert.equal(failedFrame.diagnostic.code, 'DEPENDENCY_MISSING')
  assert.equal(existsSync(join(framesDir, 'frame-0_500s.jpg')), false)
  if (existsSync(framesDir)) {
    assert.deepEqual(
      readdirSync(framesDir).filter((name) => name.startsWith('.hypit-stage-')),
      [],
    )
  }
  const kept = join(tmp, 'kept.mp4')
  writeFileSync(kept, 'original-bytes')
  const failedCut = await cutClip(
    cuts,
    { start: 1, end: 2 },
    kept,
    mediaDepsForTests({ ffmpegPath: '/nonexistent/hypit-ffmpeg' }),
  )
  expectFailure(failedCut)
  assert.equal(failedCut.diagnostic.code, 'DEPENDENCY_MISSING')
  assert.equal(readFileSync(kept, 'utf8'), 'original-bytes')
  assert.deepEqual(
    readdirSync(tmp).filter((name) => name.startsWith('.hypit-stage-')),
    [],
  )
})
