import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { extractShotMidpointPng } from '../src/remake-plan/motion.ts'
import type { RemakeShot } from '../src/remake-plan/types.ts'
import { resolveTools } from '../src/render/engine-support.ts'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { cleanupSandboxScratch, createSandboxScratch } from '../src/render/scratch.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { invocationView } from './support/mp-005-simulator-model.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'
import {
  startRemakePlanHarness,
  syntheticMultiShotBytes,
  type RemakePlanHarness,
} from './support/remake-plan-http-harness.mts'

// InfiniteCanvas/portable/desktop/popost/replica.mjs:58 → analyze.py:122–132,259–282,303–333
// SHA256 8e18a2ac00f90c7cef3df3daf58a76e432c7c80010a503c219b57c2ba9980307
// 静态核对，未运行快照。RapidOCR 无提示词，云端按 PNG 样片和毫秒时间提交。
let h: RemakePlanHarness
before(async () => {
  h = await startRemakePlanHarness()
})
after(async () => h?.close())

async function fixture(label: string) {
  const sc = await h.scenario(label, 'ic')
  h.seedOcrProfiles(sc.group.namespace)
  const video = await h.uploadMedia(sc, {
    fileName: 'ocr.mp4',
    contentType: 'video/mp4',
    bytes: syntheticMultiShotBytes(),
    category: 'video',
    purpose: 'reference',
  })
  const ref = await h.refReq(sc, '', {
    method: 'POST',
    body: { assetId: video.asset.id, versionId: video.version.versionId },
  })
  assert.equal(ref.status, 201, ref.text)
  const referenceId = (ref.body as { reference: { id: string } }).reference.id
  const create = (requestKey: string, cuts: number[], ocrProfileKey = 'ocr-default') =>
    h.planReq(sc, '', {
      method: 'POST',
      body: { requestKey, referenceId, cuts, ocrProfileKey, name: label },
    })
  return { sc, create }
}

type Detail = { plan: { planId: string }; version: { snapshot: { shots: RemakeShot[] } } }

test('IC-015 OCR 按镜内偏移舍入，单帧镜不越界，重放不再计量', async () => {
  const { sc, create } = await fixture('ocr-frames')
  const operationStart = h.modelSimulator.operations.length
  const start = modelRequests(h.modelSimulator).length
  const submit = () => create('ocr-shots', [10, 11, 41, 89])
  const response = await submit()
  assert.equal(response.status, 201, response.text)
  const shots = (response.body as Detail).version.snapshot.shots
  const sent = modelRequests(h.modelSimulator).slice(start).map(modelSubmitBody)
  // 90 帧，30 fps。绝对帧 6、10、27、67、89。第三镜起点为奇数，16.5 取 16。
  const times = [200, 333, 900, 2233, 2967]
  assert.deepEqual(
    shots.map((s) => s.ocrText[0]?.frameTimeMs),
    times,
  )
  assert.equal(sent.length, times.length)
  assert.equal(new Set(sent.map((r) => r.idempotencyKey)).size, times.length)
  for (const [i, body] of sent.entries()) {
    assert.equal(body.purpose, 'vision.ocr')
    assert.equal(body.profileKey, 'ocr-default')
    assert.deepEqual(body.parameters, {})
    const { assetVersionId } = (body.input as { ocr: { sample: { assetVersionId: string } } }).ocr.sample
    const asset = h.platform.version(assetVersionId)
    assert.ok(asset)
    assert.equal(asset.ownerNamespace, sc.group.namespace)
    assert.deepEqual(body.input, {
      ocr: {
        sample: { assetVersionId, digest: asset.sha256, mediaType: 'image/png' },
        frameTimeMs: times[i],
        minConfidence: 0.65,
      },
    })
  }
  const replay = await submit()
  assert.equal(replay.status, 200, replay.text)
  assert.deepEqual((replay.body as Detail).version.snapshot.shots, shots)
  assert.equal(modelRequests(h.modelSimulator).length - start, times.length)
  const submissions = h.modelSimulator.operations.slice(operationStart).filter((op) => op.kind === 'submit')
  assert.equal(submissions.length, times.length)
  const usageIds = submissions.map(({ invocationId }) => {
    const invocation = h.modelSimulator.invocation(sc.group.namespace, invocationId)
    assert.ok(invocation)
    assert.deepEqual(invocation.usage, {
      inputTokens: 30,
      outputTokens: 12,
      totalTokens: 42,
      providerFeeMicros: 55,
    })
    return invocation.usageId
  })
  assert.equal(new Set(usageIds).size, times.length)
})

const frameTimeMs = 1667
async function fixedReceipt(
  { sc, create }: Awaited<ReturnType<typeof fixture>>,
  key: string,
  lines: readonly unknown[],
) {
  const seed = await create('ocr-seed', [])
  assert.equal(seed.status, 201, seed.text)
  const op = h.modelSimulator.operations.findLast((o) => o.kind === 'submit')
  assert.ok(op)
  const original = h.modelSimulator.invocation(sc.group.namespace, op.invocationId)
  assert.ok(original)
  h.modelSimulator.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-ic015-' + key,
    replayed: false,
    invocation: {
      ...invocationView(original),
      invocationId: 'inv_ic015' + key,
      usageId: 'usage_ic015' + key,
      output: { frameTimeMs, lines },
    },
  })
  return create(key, [])
}

test('IC-015 OCR 重开保留未知置信度，仍过滤低分、页码与过小文字', async () => {
  const context = await fixture('ocr-null')
  const unknown = { frameTimeMs, text: '未知分数', box: [0.1, 0.4, 0.3, 0.04], confidence: null }
  const known = { ...unknown, text: '达标', confidence: 0.65, box: [0.1, 0.2, 0.3, 0.04] }
  const response = await fixedReceipt(context, 'ocr-null-mixed', [
    unknown,
    { ...unknown, text: '12 / 23' },
    { ...unknown, text: '过小', box: [0.1, 0.3, 0.2, 0.01] },
    { ...unknown, text: '低分', confidence: 0.649 },
    known,
  ])
  assert.equal(response.status, 201, response.text)
  const { plan, version } = response.body as Detail
  assert.equal(version.snapshot.shots[0]?.ocrBlocked, null)
  assert.deepEqual(version.snapshot.shots[0]?.ocrText, [known, unknown])
  const opened = await h.planReq(context.sc, '/' + plan.planId)
  assert.equal(opened.status, 200, opened.text)
  assert.deepEqual((opened.body as Detail).version.snapshot.shots[0]?.ocrText, [known, unknown])
})

test('IC-015 OCR 固定回执先过滤再排序取六行，重开保留文本和对应坐标', async () => {
  const { sc, create } = await fixture('ocr-lines')
  const row = (text: string, y: number, height = 0.04, confidence = 0.9) => ({
    text,
    frameTimeMs,
    box: [0.123456, y, 0.3, height],
    confidence,
  })
  const long = '字'.repeat(109) + '😀'
  const lines = [
    row('第七', 0.92),
    row('页码', 0.93),
    row('太小', 0.07, 0.0169),
    row('1', 0.09),
    row('１２３ / ２', 0.1),
    row('1 22', 0.11),
    row('123', 0.12),
    row('低分', 0.14, 0.04, 0.649),
    row('顶部', 0.054),
    row(long + '尾', 0.8),
    row('1234', 0.6),
    row(' 1 ', 0.5),
    row('B', 0.3),
    row('A', 0.3),
    row('边界', 0.055, 0.017, 0.65),
  ]
  const response = await fixedReceipt({ sc, create }, 'ocr-fixed', lines)
  assert.equal(response.status, 201, response.text)
  const { plan, version } = response.body as Detail
  const shot = version.snapshot.shots[0]!
  assert.equal(shot.ocrBlocked, null)
  assert.deepEqual(
    shot.ocrText.map((l) => l.text),
    ['边界', 'A', 'B', ' 1 ', '1234', long],
  )
  assert.deepEqual(shot.ocrText[0], {
    frameTimeMs,
    text: '边界',
    confidence: 0.65,
    box: [0.1235, 0.055, 0.3, 0.017],
  })
  const opened = await h.planReq(sc, '/' + plan.planId)
  assert.equal(opened.status, 200, opened.text)
  assert.deepEqual((opened.body as Detail).version.snapshot.shots[0]?.ocrText, shot.ocrText)
})

test('IC-015 OCR 发出的 PNG 取第 6 帧，长边限制 840，短边等比舍入', async (t) => {
  const scratch = await createSandboxScratch()
  t.after(() => cleanupSandboxScratch(scratch))
  const deps = resolveTools(undefined)
  const videoPath = join(scratch.workDir, 'probe.mp4')
  const outputPath = join(scratch.workDir, 'probe.png')
  execFileSync(
    deps.ffmpegPath,
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      "color=black:s=960x540:r=30,drawbox=color=white:t=fill:enable='eq(n,6)'",
      '-frames:v',
      '10',
      '-c:v',
      'libx264',
      videoPath,
    ],
    { timeout: 15000 },
  )
  const ctx = {
    deps,
    env: buildSandboxEnv(scratch),
    deadline: Date.now() + 15000,
    job: createSandboxJob(scratch, { env: { NODE_ENV: 'test', OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local' } }),
  }
  const time = await extractShotMidpointPng({
    video: { path: videoPath, width: 960, height: 540 },
    outputPath,
    shot: { startFrame: 0, endFrame: 10 },
    ctx,
  })
  assert.equal(time, 200)
  const png = await readFile(outputPath)
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [840, 472])
  const pixel = execFileSync(
    deps.ffmpegPath,
    ['-v', 'error', '-i', outputPath, '-vf', 'scale=1:1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
    { timeout: 15000 },
  )
  assert.ok(pixel[0]! > 245)
})

test('IC-015 OCR 空回执和全部为页码的镜头不编造字幕', async () => {
  const { sc, create } = await fixture('ocr-blank')
  const response = await create('ocr-blank-only', [], 'ocr-blank')
  assert.equal(response.status, 201, response.text)
  const empty = (response.body as Detail).version.snapshot.shots[0]!
  assert.deepEqual(empty.ocrText, [])
  assert.equal(empty.ocrBlocked, null)
  const lines = ['1', '12', '123', '９９', '12/34', '1  /  23'].map((text) => ({
    frameTimeMs,
    text,
    box: [0.1, 0.92, 0.2, 0.04],
    confidence: 1,
  }))
  const digits = await fixedReceipt({ sc, create }, 'ocr-digits', lines)
  assert.equal(digits.status, 201, digits.text)
  const shot = (digits.body as Detail).version.snapshot.shots[0]!
  assert.deepEqual(shot.ocrText, [])
  assert.equal(shot.ocrBlocked, null)
})
