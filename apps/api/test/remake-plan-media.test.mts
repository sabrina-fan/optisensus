import { isRecord } from '../src/mp-005-contract-base.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
import { probeMedia, type MediaContext } from '../src/popost/media-run.ts'
import { resolveTools } from '../src/render/engine-support.ts'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { cleanupSandboxScratch, createSandboxScratch } from '../src/render/scratch.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import {
  analyzeNormalizedVideo,
  auditRenderedMovie,
  decodeAnalysisFrames,
  normalizeWorkingVideo,
} from '../src/remake-plan/motion.ts'
import { frameAt } from '../src/remake-plan/motion-math.ts'
import { renderReplicaMovie } from '../src/remake-plan/render-media.ts'
import type { RemakePlanSnapshot } from '../src/remake-plan/types.ts'
import {
  generateReplacementPng,
  generateSyntheticMultiShotMp4,
} from './support/remake-plan-media-fixtures.mts'

function makeCtx(scratch: Awaited<ReturnType<typeof createSandboxScratch>>): MediaContext {
  const tools = resolveTools(undefined)
  return {
    deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
    env: buildSandboxEnv({
      tmpDir: scratch.tmpDir,
      homeDir: scratch.homeDir,
      configDir: scratch.configDir,
      cacheDir: scratch.cacheDir,
    }),
    deadline: Date.now() + 60_000,
    job: createSandboxJob(scratch),
  }
}

function meanPixelDiff(a: Uint8Array, b: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i]! - b[i]!)
  return sum / a.length
}

function meanRgb(frame: Uint8Array): [number, number, number] {
  let r = 0
  let g = 0
  let b = 0
  const n = frame.length / 3
  for (let i = 0; i < frame.length; i += 3) {
    r += frame[i]!
    g += frame[i + 1]!
    b += frame[i + 2]!
  }
  return [r / n, g / n, b / n]
}

function buildMediaSnapshot(
  analyzed: Awaited<ReturnType<typeof analyzeNormalizedVideo>>,
): RemakePlanSnapshot {
  const shots = analyzed.shots.map((shot) => {
    if (shot.index === 0) return { ...shot, camera: 'push' as const, amount: 100 }
    if (shot.index === 1) {
      return {
        ...shot,
        transition: 'dissolve' as const,
        transitionFrames: 8,
        camera: 'left' as const,
        amount: 100,
        replacement: {
          assetId: 'asset_rep',
          versionId: 'av_rep_v1',
          objectVersion: 'av_rep_v1',
          sha256: 'b'.repeat(64),
          contentType: 'image/png',
          fileName: 'rep.png',
          kind: 'image' as const,
        },
      }
    }
    return { ...shot, transition: 'wipe' as const, transitionFrames: 6, direction: 'right' as const }
  })
  return {
    format: 'optisensus.remake-plan@1',
    name: '媒体测试',
    referenceId: 'rr_media',
    sourceVersionId: 'av_ref_v1',
    sourceObjectVersion: 'av_ref_v1',
    sourceSha256: 'a'.repeat(64),
    width: analyzed.width,
    height: analyzed.height,
    fps: 30,
    frames: analyzed.frames,
    durationSeconds: Number((analyzed.frames / 30).toFixed(3)),
    fontFamily: 'Noto Sans CJK SC',
    audio: { sound: 'original', volume: 100 },
    depth: null,
    shots,
  }
}

async function prepareFixtureSnapshot(workDir: string, ctx: MediaContext) {
  const rawPath = join(workDir, 'multi-raw.mp4')
  const workingPath = join(workDir, 'multi-30.mp4')
  const repPngPath = join(workDir, 'rep.png')
  const shortMp4Path = join(workDir, 'short.mp4')
  generateSyntheticMultiShotMp4(ctx.deps.ffmpegPath, rawPath)
  generateReplacementPng(ctx.deps.ffmpegPath, repPngPath)
  execFileSync(
    ctx.deps.ffmpegPath,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=320x180:d=0.4:r=30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      shortMp4Path,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], timeout: 15_000 },
  )
  const normalized = await normalizeWorkingVideo({ sourcePath: rawPath, outputPath: workingPath, ctx })
  assert.equal(normalized.frames, 90)
  assert.equal(normalized.hasAudio, true)
  const analyzed = await analyzeNormalizedVideo({
    video: normalized,
    workDir,
    ctx,
    sourceMeta: {
      referenceId: 'rr_media',
      assetId: 'asset_ref',
      sourceVersionId: 'av_ref_v1',
      sourceObjectVersion: 'av_ref_v1',
      sha256: 'a'.repeat(64),
    },
  })
  assert.equal(analyzed.shots.length, 3)
  assert.equal(analyzed.silent, false)
  const snapshot = buildMediaSnapshot(analyzed)
  return { normalized, snapshot, shots: snapshot.shots, repPngPath, shortMp4Path }
}

async function assertMotionAndTransition(input: {
  snapshot: RemakePlanSnapshot
  normalizedPath: string
  repPngPath: string
  workDir: string
  ctx: MediaContext
}) {
  const { snapshot, normalizedPath, repPngPath, workDir, ctx } = input
  const encoded = await renderReplicaMovie({
    snapshot,
    sourceVideoPath: normalizedPath,
    hasSourceAudio: true,
    replacementFiles: new Map([[1, repPngPath]]),
    workDir,
    ctx,
  })
  assert.equal(encoded.pages.length, 3)
  const probed = await probeMedia(ctx, encoded.moviePath, true)
  assert.equal(probed.video?.frameCount, 90)
  assert.equal(probed.audio?.sampleRate, 48000)
  assert.equal(probed.audio?.channels, 2)
  const outRaw = await decodeAnalysisFrames(encoded.moviePath, workDir, ctx, 'verify-out')
  assert.ok(meanPixelDiff(frameAt(outRaw, 2), frameAt(outRaw, 22)) > 5)
  const shot1 = snapshot.shots[1]!
  const midShot1 = frameAt(outRaw, shot1.startFrame + Math.floor(shot1.frames / 2))
  assert.ok(meanPixelDiff(frameAt(outRaw, shot1.startFrame + 9), frameAt(outRaw, shot1.endFrame - 3)) > 3)
  const [r, g, b] = meanRgb(midShot1)
  assert.ok(r > 120 && b > 120 && r > g, `rgb=${r},${g},${b}`)
  const blendMid = frameAt(outRaw, shot1.startFrame + 4)
  assert.ok(
    meanPixelDiff(blendMid, frameAt(outRaw, shot1.startFrame - 2)) > 5 &&
      meanPixelDiff(blendMid, midShot1) > 5,
  )
  const audit = await auditRenderedMovie({
    referencePath: normalizedPath,
    moviePath: encoded.moviePath,
    shots: snapshot.shots,
    checkAudio: true,
    workDir,
    ctx,
  })
  assert.ok(audit.timing.length >= 2)
  assert.ok(audit.audioMatch !== null && audit.audioMatch > 0.8)
}

async function assertStaticPush(input: {
  snapshot: RemakePlanSnapshot
  normalizedPath: string
  repPngPath: string
  workDir: string
  ctx: MediaContext
}) {
  const pushShot = input.snapshot.shots[1]!
  const pushSnapshot: RemakePlanSnapshot = {
    ...input.snapshot,
    shots: input.snapshot.shots.map((shot) =>
      shot.index === 1 ? { ...shot, camera: 'push' as const, amount: 100 } : shot,
    ),
  }
  const pushEncoded = await renderReplicaMovie({
    snapshot: pushSnapshot,
    sourceVideoPath: input.normalizedPath,
    hasSourceAudio: true,
    replacementFiles: new Map([[1, input.repPngPath]]),
    workDir: input.workDir,
    ctx: input.ctx,
  })
  const pushRaw = await decodeAnalysisFrames(pushEncoded.moviePath, input.workDir, input.ctx, 'verify-push')
  assert.ok(
    meanPixelDiff(frameAt(pushRaw, pushShot.startFrame + 9), frameAt(pushRaw, pushShot.endFrame - 3)) > 2,
  )
}

async function assertShortVideoAndCancel(input: {
  snapshot: RemakePlanSnapshot
  normalizedPath: string
  repPngPath: string
  shortMp4Path: string
  workDir: string
  ctx: MediaContext
}) {
  const shortSnapshot: RemakePlanSnapshot = {
    ...input.snapshot,
    shots: input.snapshot.shots.map((shot) =>
      shot.index === 1
        ? {
            ...shot,
            replacement: {
              ...shot.replacement!,
              kind: 'video',
              contentType: 'video/mp4',
              fileName: 'short.mp4',
            },
          }
        : shot,
    ),
  }
  await assert.rejects(
    () =>
      renderReplicaMovie({
        snapshot: shortSnapshot,
        sourceVideoPath: input.normalizedPath,
        hasSourceAudio: true,
        replacementFiles: new Map([[1, input.shortMp4Path]]),
        workDir: input.workDir,
        ctx: input.ctx,
      }),
    (error: unknown) => error instanceof Error && 'code' in error && error.code === 'REMAKE_MEDIA_TOO_SHORT',
  )
  const aborted = new AbortController()
  aborted.abort()
  await assert.rejects(
    () =>
      renderReplicaMovie({
        snapshot: input.snapshot,
        sourceVideoPath: input.normalizedPath,
        hasSourceAudio: true,
        replacementFiles: new Map([[1, input.repPngPath]]),
        workDir: input.workDir,
        ctx: input.ctx,
        signal: aborted.signal,
      }),
    (error: unknown) => error instanceof Error && 'code' in error && error.code === 'REMAKE_PLAN_CANCELLED',
  )
  await writeFile(join(input.workDir, 'copy.png'), await readFile(input.repPngPath))
}

async function assertStaticPushAndRejections(input: {
  snapshot: RemakePlanSnapshot
  normalizedPath: string
  repPngPath: string
  shortMp4Path: string
  workDir: string
  ctx: MediaContext
}) {
  await assertStaticPush(input)
  await assertShortVideoAndCancel(input)
}

test('真实 FFmpeg：分镜识别、单镜替换、真实运镜与转场、音轨相关性及取消', async () => {
  const scratch = await createSandboxScratch()
  try {
    const ctx = makeCtx(scratch)
    const fixture = await prepareFixtureSnapshot(scratch.workDir, ctx)
    await assertMotionAndTransition({
      snapshot: fixture.snapshot,
      normalizedPath: fixture.normalized.path,
      repPngPath: fixture.repPngPath,
      workDir: scratch.workDir,
      ctx,
    })
    await assertStaticPushAndRejections({
      snapshot: fixture.snapshot,
      normalizedPath: fixture.normalized.path,
      repPngPath: fixture.repPngPath,
      shortMp4Path: fixture.shortMp4Path,
      workDir: scratch.workDir,
      ctx,
    })
  } finally {
    await cleanupSandboxScratch(scratch)
  }
})

type TransitionFixture = Awaited<ReturnType<typeof prepareFixtureSnapshot>>

async function checkDissolve(
  fixture: TransitionFixture,
  ctx: MediaContext,
  workDir: string,
  mode: 'original' | 'image' | 'longVideo',
) {
  const { snapshot, normalized, repPngPath } = fixture
  const [first, second, third] = snapshot.shots
  assert.ok(first && second && third && second.replacement)
  const replacementFiles = new Map<number, string>()
  const shots = [first, second, third]
  if (mode === 'image') replacementFiles.set(1, repPngPath)
  else shots[1] = { ...second, replacement: null }
  if (mode === 'longVideo') {
    // 替换视频的第二秒是红色，本镜只应该使用第一秒的蓝色画面。
    replacementFiles.set(0, normalized.path)
    shots[0] = {
      ...first,
      replacement: { ...second.replacement, kind: 'video', contentType: 'video/mp4', fileName: 'long.mp4' },
    }
  }
  const encoded = await renderReplicaMovie({
    snapshot: { ...snapshot, shots },
    sourceVideoPath: normalized.path,
    hasSourceAudio: true,
    replacementFiles,
    workDir,
    ctx,
  })
  const probe = await probeMedia(ctx, encoded.moviePath, true)
  assert.equal(probe.video?.frameCount, snapshot.frames)
  const raw = await decodeAnalysisFrames(encoded.moviePath, workDir, ctx, 'dissolve-' + mode)
  const before = meanRgb(frameAt(raw, second.startFrame - 1))
  const middle = meanRgb(frameAt(raw, second.startFrame + second.transitionFrames / 2))
  const after = meanRgb(frameAt(raw, second.startFrame + second.transitionFrames))
  assert.ok(before[2] > before[0] + 60, mode + ' 应从上一镜蓝色进入')
  assert.ok(after[0] > 120 && (mode === 'image' ? after[2] > 120 : after[2] < 100), mode + ' 下一镜画面错误')
  for (const [channel, actual] of middle.entries()) {
    const expected = (before[channel]! + after[channel]!) / 2
    assert.ok(
      Math.abs(actual - expected) < 35,
      mode + ' 溶解中点应包含两镜画面 ' + JSON.stringify({ before, middle, after }),
    )
  }
}

test('分镜溶解只混合上一镜尾帧与新镜画面，排除原片和替换视频的镜外帧', async () => {
  const scratch = await createSandboxScratch()
  try {
    const ctx = makeCtx(scratch)
    const fixture = await prepareFixtureSnapshot(scratch.workDir, ctx)
    for (const mode of ['original', 'image', 'longVideo'] as const) {
      await checkDissolve(fixture, ctx, scratch.workDir, mode)
    }
  } finally {
    await cleanupSandboxScratch(scratch)
  }
})

import { readZipEntries } from './support/popost-fixtures.mts'
import { sha256Hex } from '../src/popost/canonical.ts'
test('IC-015 换配音进入最终 AAC，不得静音或保留原片 440Hz', async () => {
  const scratch = await createSandboxScratch()
  try {
    const ctx = makeCtx(scratch)
    const { workDir } = scratch
    const { snapshot, normalized, repPngPath } = await prepareFixtureSnapshot(workDir, ctx)
    const wavPath = join(workDir, 'new.wav')
    execFileSync(
      ctx.deps.ffmpegPath,
      ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=1:sample_rate=48000', wavPath],
      { timeout: 8000 },
    )
    const { RemakePlanRenderer } = (await import(
      new URL('../dist/remake-plan/renderer.service.js', import.meta.url).href
    )) as typeof import('../src/remake-plan/renderer.service.js')
    type Dependencies = ConstructorParameters<typeof RemakePlanRenderer>
    let references = 0
    const assets: Pick<Dependencies[0]['assets'], 'callerOf' | 'downloadInput'> = {
      callerOf: () => ({ ownerNamespace: 'n', actorId: 'u' }),
      downloadInput: async (_: unknown, versionId: string) => {
        if (versionId === snapshot.sourceVersionId) references++
        const [path, contentType] =
          versionId === 'take'
            ? ([wavPath, 'audio/wav'] as const)
            : versionId === 'av_rep_v1'
              ? ([repPngPath, 'image/png'] as const)
              : ([normalized.path, 'video/mp4'] as const)
        const bytes = await readFile(path)
        return {
          bytes,
          version: {
            versionId,
            fileName: versionId,
            retentionClass: 'test',
            createdAt: '2026-01-01T00:00:00Z',
            graceUntil: '2026-01-02T00:00:00Z',
            retentionUntil: '2026-01-03T00:00:00Z',
            status: 'ready',
            contentType,
            byteSize: bytes.length,
            sha256: sha256Hex(bytes),
          },
        }
      },
    }
    const unexpected = (): never =>
      assert.fail('recordings at zero reference volume must not call the gateway')
    const speech: Pick<Dependencies[1], 'dubGateway'> = {
      dubGateway: () => ({
        model: {
          listCapabilities: unexpected,
          submitInvocation: unexpected,
          lookupInvocation: unexpected,
          getInvocation: unexpected,
          cancelInvocation: unexpected,
          getUsageDetail: unexpected,
        },
        trace: 'test',
      }),
    }
    // Only the asset and dub ports are used for an all-recorded render.
    const platform: Pick<Dependencies[0], 'assets'> = { assets: assets as Dependencies[0]['assets'] }
    const renderer = new RemakePlanRenderer(platform as Dependencies[0], speech as Dependencies[1])
    const result = await renderer.render({
      runId: 'dub',
      kind: 'export',
      engine: 'self',
      actor: { ownerNamespace: 'n', userId: 'u' },
      scope: {
        ownerNamespace: 'n',
        userId: 'u',
        projectId: 'p',
        workspaceId: 'w',
        workbench: 'ic',
        role: 'member',
        canWrite: true,
      },
      snapshotDigest: 'a'.repeat(64),
      planDigest: 'b'.repeat(64),
      voiceAudit: null,
      speechEvidence: null,
      snapshot: {
        ...snapshot,
        sourceSha256: sha256Hex(await readFile(normalized.path)),
        audio: {
          sound: 'dub',
          volume: 0,
          voice: { enabled: false, profileKey: null, voice: null, parameters: {} },
          recordings: ['take', 'take', 'take'],
          dub: {
            mode: 'compatible',
            scene: 'Audio',
            align: false,
            vadProfile: null,
            separationProfile: null,
          },
        },
      },
    })
    assert.equal(references, 1)
    const entries = readZipEntries(result.bytes)
    const moviePath = join(workDir, 'dub-export.mp4')
    await writeFile(moviePath, entries.get('movie.mp4')!)
    const review: unknown = JSON.parse(entries.get('project/remake-review.json')!.toString())
    assert.ok(isRecord(review) && isRecord(review.dubbing) && Array.isArray(review.dubbing.scenes))
    assert.equal(review.dubbing.scenes.length, 3)
    const secondScene: unknown = review.dubbing.scenes[1]
    assert.ok(isRecord(secondScene))
    assert.equal(secondScene.rate, 1)
    const pcm = execFileSync(
      ctx.deps.ffmpegPath,
      ['-v', 'error', '-i', moviePath, '-ac', '1', '-f', 's16le', '-'],
      { timeout: 8000 },
    )
    for (const start of [12000, 60000, 108000]) {
      const power = (hz: number) => {
        let x = 0,
          y = 0
        for (let i = 0; i < 4800; i++) {
          const sample = pcm.readInt16LE(2 * (start + i))
          x += sample * Math.sin((2 * Math.PI * hz * i) / 48000)
          y += sample * Math.cos((2 * Math.PI * hz * i) / 48000)
        }
        return Math.hypot(x, y) / 2400
      }
      assert.ok(power(880) > 1500)
      assert.ok(power(440) < 30)
    }
  } finally {
    await cleanupSandboxScratch(scratch)
  }
})
