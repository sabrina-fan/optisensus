import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  createAnimationTemplate,
  uploadAnimationImage,
  renderOf,
  snapshotBody,
} from './support/animation-http-flow.mts'
import { createSnapshotFrom, projectRequest, postSnapshot } from './support/animation-http-scenarios.mts'
import {
  approveStage,
  createLayoutFlow,
  createEditFixture,
  editRequest,
  assertEditError,
  editOf,
  type EditArtifactView,
  type EditApprovalView,
  type EditApprovalTarget,
} from './support/edit-approval-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import {
  createReferenceScenario,
  referenceContext,
  seedStyleProfile,
} from './support/reference-http-flow.mts'
import {
  activateProposal,
  createAnalysis,
  createReferenceProposal,
} from './support/reference-http-asserts.mts'
import { uploadNewAsset } from './support/assets-http-flow.mts'

function pixel(pixels: Buffer, frame: number, x: number, y: number, channel = 0) {
  return pixels.readUInt8(((frame * 90 + y) * 160 + x) * 3 + channel)
}

function titleRedPeak(pixels: Buffer, frame: number, y: number) {
  let peak = 0
  for (let row = y - 6; row < y + 6; row++)
    for (let x = 45; x < 115; x++) peak = Math.max(peak, pixel(pixels, frame, x, row))
  return peak
}

const dir = new URL('../../../.cache/qa71/', import.meta.url)

async function decode(name: string, artifact: EditArtifactView, seconds = 2) {
  assert.ok(artifact.playback)
  const url = new URL(artifact.playback.url)
  assert.equal(url.protocol, 'http:')
  assert.equal(url.hostname, '127.0.0.1')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.ok(response.ok)
  const input = Buffer.from(await response.arrayBuffer())
  assert.equal(createHash('sha256').update(input).digest('hex'), artifact.outputSha256)
  await writeFile(new URL(name + '.mp4', dir), input)
  const probe = execFileSync(
    ffprobePathForTests(),
    ['-v', 'error', '-show_entries', 'stream=codec_name,duration,nb_frames', '-of', 'json', 'pipe:0'],
    { input, timeout: 10000 },
  )
  const read = (args: string[]) =>
    execFileSync(ffmpegPathForTests(), ['-v', 'error', '-i', 'pipe:0', ...args, 'pipe:1'], {
      input,
      timeout: 10000,
    })
  const pcm = read(['-ac', '1', '-ar', '8000', '-f', 's16le'])
  const pixels = read(['-pix_fmt', 'rgb24', '-f', 'rawvideo'])
  const { streams } = JSON.parse(probe.toString()) as { streams: { codec_name: string; duration: string }[] }
  const media = streams.map((stream) => [stream.codec_name, Number(stream.duration)])
  console.log(name, media, { pcmBytes: pcm.length, nonSilent: pcm.some((x) => x !== 0) })
  assert.deepEqual(media, [
    ['h264', seconds],
    ['aac', seconds],
  ])
  assert.equal(pcm.length, seconds * 16000)
  // 图片卡片未绑定旁白，不得误用参考视频或同项目的其他音轨。
  assert.ok(pcm.every((byte) => byte === 0))
  assert.equal(pixels.length, 160 * 90 * 3 * 2 * seconds)
  return pixels
}

test('CY-005/006 审批后按锁定版式渲染短片', async (t) => {
  await mkdir(dir, { recursive: true })
  const env = await startApiHttpTestEnvironment({
    batch: 'cysample',
    label: '合成参考审批',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  try {
    const ctx = referenceContext(env)
    await t.test('无参考路线图覆盖十秒全长，进度指示由左到右', () => route(ctx))
    await t.test('无参考看板分步入场，拒绝过期确认', () => board(ctx))
    await t.test('参考提案三帧审批后，暗场主体推近且标题淡入', () => reference(env, ctx))
  } finally {
    await env.stop()
  }
})

async function reference(
  env: Awaited<ReturnType<typeof startApiHttpTestEnvironment>>,
  ctx: ReturnType<typeof referenceContext>,
) {
  const target = await createReferenceScenario(env, ctx, 'sampleqa', 5)
  seedStyleProfile(env, target.group, 'style-default', 'vendor-l-style-proposal-v1')
  const analysis = await createAnalysis(ctx, target, {
    asset: target.asset,
    startSeconds: 0.5,
    endSeconds: 2,
  })
  const proposal = await createReferenceProposal(ctx, target, analysis.analysisId, {
    profileKey: 'style-default',
    idempotencyKey: 'prop-sampleqa',
  })
  await activateProposal(ctx, target, proposal.proposalId)
  const asset = await uploadAnimationImage(ctx, target)
  const template = await createAnimationTemplate(ctx, target.group, '合成暗场')
  const snapshot = await createSnapshotFrom(ctx, target, asset, template, {
    width: 160,
    height: 90,
    fps: 2,
    frames: 4,
  })
  const edit = await createLayoutFlow(ctx, target, snapshot.snapshotId, proposal.proposalId)
  const sample = editOf(
    await approveStage(ctx, target, edit.editId, {
      stage: 'screenshots',
      version: edit.version,
      frameIndices: [0, 1, 2],
    }),
  )
  assert.ok(sample.sample)
  const first = await decode('reference-sample', sample.sample)
  const final = await checkFinal(ctx, target, sample, 'reference', first)
  for (const output of [sample.sample, final]) {
    const render = renderOf(await projectRequest(ctx, target, '/renders/' + output.renderId), 200)
    assert.deepEqual(render.manifest.layout, {
      layoutKey: 'stage-dark',
      variant: 0,
      palette: ['#121417', '#f2efe9', '#7fb7be'],
      screenshotDigest: sample.screenshotSnapshot?.digest,
    })
  }
  console.log(
    '主体上边缘蓝通道及标题红通道峰值',
    [0, 1, 2, 3].map((i) => [pixel(first, i, 80, 7, 2), titleRedPeak(first, i, 43)]),
  )
  assert.ok(pixel(first, 3, 80, 7, 2) > pixel(first, 0, 80, 7, 2) + 60)
  assert.ok(titleRedPeak(first, 3, 43) > titleRedPeak(first, 0, 43) + 80)
}

async function makeOriginal() {
  const clip = new URL('tone.mp4', dir)
  execFileSync(
    ffmpegPathForTests(),
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=160x90:rate=2:duration=12',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=560:duration=12',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      fileURLToPath(clip),
    ],
    { timeout: 10000 },
  )
  return readFile(clip)
}

async function board(ctx: ReturnType<typeof referenceContext>) {
  const { target, secondSnapshot, proposalId, asset, template } = await createEditFixture(ctx, 'boardqa')
  const bytes = await makeOriginal()
  const original = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'tone.mp4',
    contentType: 'video/mp4',
    bytes,
    name: '合成原片',
    category: 'video',
    purpose: 'source',
  })
  const source = { assetId: original.asset.id, versionId: original.version.versionId }
  const body = { animationSnapshotId: secondSnapshot.snapshotId, proposalId }
  // 当前静音卡片契约应明确拒绝不支持的输入，防止静默丢失原声或区间。
  for (const [key, result] of [
    ['original', await postSnapshot(ctx, target, snapshotBody(original, template))],
    [
      'long',
      await postSnapshot(
        ctx,
        target,
        snapshotBody(asset, template, { width: 160, height: 90, fps: 2, frames: 24 }),
      ),
    ],
    ['voice', await editRequest(ctx, target, '', { method: 'POST', body: { ...body, source } })],
    [
      'range',
      await editRequest(ctx, target, '', {
        method: 'POST',
        body: { ...body, sampleRange: { startFrame: 2, endFrame: 22 } },
      }),
    ],
  ] as const) {
    console.log(key, result.status, (result.body as { code: string }).code)
    assert.equal(result.status, key === 'original' || key === 'long' ? 422 : 400)
  }
  const edit = await createLayoutFlow(ctx, target, secondSnapshot.snapshotId, proposalId)
  assert.deepEqual(edit.sampleRange, { startSeconds: 0, endSeconds: 2, startFrame: 0, endFrame: 4 })
  const sample = editOf(
    await approveStage(ctx, target, edit.editId, { stage: 'screenshots', version: edit.version, slot: 'B' }),
  )
  assert.ok(sample.sample)
  const first = await decode('board-sample', sample.sample)
  assertEditError(
    await approveStage(ctx, target, edit.editId, { stage: 'sample', version: edit.version }),
    409,
    'EDIT_APPROVAL_VERSION_MISMATCH',
  )
  await checkFinal(ctx, target, sample, 'board', first)
  console.log(
    '看板标题红通道峰值',
    [0, 1, 2, 3].map((i) => titleRedPeak(first, i, 71)),
  )
  assert.ok(titleRedPeak(first, 3, 71) > titleRedPeak(first, 0, 71) + 80)
}

async function route(ctx: ReturnType<typeof referenceContext>) {
  const { target, asset, template, proposalId } = await createEditFixture(ctx, 'routeqa')
  const snapshot = await createSnapshotFrom(ctx, target, asset, template, {
    width: 160,
    height: 90,
    fps: 2,
    frames: 20,
  })
  const edit = await createLayoutFlow(ctx, target, snapshot.snapshotId, proposalId)
  const sample = editOf(
    await approveStage(ctx, target, edit.editId, { stage: 'screenshots', version: edit.version, slot: 'A' }),
  )
  assert.deepEqual(sample.sampleRange, { startSeconds: 0, endSeconds: 10, startFrame: 0, endFrame: 20 })
  assert.ok(sample.sample)
  const first = await decode('route-sample', sample.sample, 10)
  await checkFinal(ctx, target, sample, 'route', first)
  assert.ok(pixel(first, 0, 12, 88) > pixel(first, 19, 12, 88) + 100)
  assert.ok(pixel(first, 19, 148, 88) > pixel(first, 0, 148, 88) + 100)
}

async function checkFinal(
  ctx: ReturnType<typeof referenceContext>,
  target: EditApprovalTarget,
  sample: EditApprovalView,
  name: string,
  pixels: Buffer,
) {
  const final = editOf(
    await approveStage(ctx, target, sample.editId, { stage: 'sample', version: sample.version }),
  )
  const output = final.final
  assert.ok(output)
  const approval = final.approvals.at(-1)
  assert.equal(approval?.stage, 'sample')
  assert.equal(output.approvalId, approval?.id)
  assert.equal(output.approvedByUserId, approval?.actorUserId)
  assert.equal(output.screenshotSnapshotDigest, sample.screenshotSnapshot?.digest)
  assert.equal(output.outputSha256, sample.sample?.outputSha256)
  assert.ok(pixels.equals(await decode(name + '-final', output, sample.timeline.durationSeconds)))
  return output
}
