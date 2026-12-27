import { PopostSpeechService } from '../popost/speech.service.ts'
import { planVoiceScenes, type VoicePlanResult } from '../popost/voice-plan.ts'
import type { SpeechOrders } from '../popost/speech-orders.ts'
import { compareDubTiming } from './voice-audit.ts'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Inject, Injectable } from '@nestjs/common'
import { sha256Hex } from '../popost/canonical.ts'
import { PopostError } from '../popost/errors.ts'
import { requirePopostEngine, type PopostEngineAccess } from '../popost/license.ts'
import { probeMedia } from '../popost/media-run.ts'
import type { PopostSpec } from '../popost/types.ts'
import { isRenderError } from '../render/errors.ts'
import { resolveTools } from '../render/engine-support.ts'
import { readToolVersions, type ProbedMedia } from '../render/media.ts'
import { buildSandboxEnv } from '../render/sandbox-policy.ts'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from '../render/scratch.ts'
import { createSandboxJob } from '../render/sandbox-runtime.ts'
import { auditRenderedMovie, normalizeWorkingVideo } from './motion.ts'
import { RemakePlanError } from './errors.ts'
import { RemakePlanPlatformService } from './platform.service.ts'
import { renderReplicaMovie } from './render-media.ts'
import type { RemakePlanSnapshot, RemakeReviewReport, RemakeVoiceAudit } from './types.ts'

import {
  previewOutcome,
  exportOutcome,
  popostSpecAdapter,
  RENDER_BUDGET_MS,
  type ReplicaRenderJob,
  type ReplicaRenderOutcome,
} from './render-outcome.ts'

export type { ReplicaRenderJob, ReplicaRenderOutcome }
const TOOL_VERSION_TIMEOUT_MS = 10_000

function mapFailure(error: unknown): RemakePlanError {
  if (error instanceof RemakePlanError) return error
  if (error instanceof PopostError) {
    if (error.code === 'POPOST_LICENSE_BLOCKED') {
      return new RemakePlanError('POPOST_LICENSE_BLOCKED', error.message)
    }
    if (error.code === 'POPOST_FONT_UNAVAILABLE') {
      return new RemakePlanError('POPOST_FONT_UNAVAILABLE', error.message)
    }
    return new RemakePlanError('REMAKE_PLAN_RENDER_FAILED', error.message)
  }
  if (isRenderError(error)) {
    if (error.code === 'RENDER_TIMEOUT') return new RemakePlanError('REMAKE_PLAN_TIMEOUT', error.message)
    return new RemakePlanError('REMAKE_PLAN_RENDER_FAILED', error.message)
  }
  return new RemakePlanError(
    'REMAKE_PLAN_RENDER_FAILED',
    error instanceof Error ? error.message.slice(0, 320) : '复刻渲染失败',
  )
}

function extensionOf(contentType: string, kind: 'image' | 'video'): string {
  const clean = contentType.toLowerCase().split(';')[0]?.trim() ?? ''
  if (clean === 'image/png') return 'png'
  if (clean === 'image/jpeg') return 'jpg'
  if (clean === 'image/webp') return 'webp'
  if (clean === 'video/webm') return 'webm'
  if (clean === 'video/quicktime') return 'mov'
  return kind === 'image' ? 'png' : 'mp4'
}

function buildReviewReport(input: {
  snapshot: RemakePlanSnapshot
  depthUsedShots: RemakeReviewReport['depthUsedShots']
  movieHash: string
  outputFrames: number
  audioSeconds: number
  audioMatch: number | null
  timing: RemakeReviewReport['timing']
  voiceAudit: RemakeVoiceAudit | null
}): RemakeReviewReport {
  const unreplacedShots = input.snapshot.shots.filter((s) => s.replacement === null).map((s) => s.index + 1)
  const replacedShots = input.snapshot.shots.filter((s) => s.replacement !== null).map((s) => s.index + 1)
  const { depthUsedShots } = input
  const motionFlagged = input.timing
    .filter((entry) => entry.activity < 0.58 || Math.abs(entry.peakOffset ?? 0) > 6)
    .map((entry) => entry.shot)
  const lowConf = input.snapshot.shots
    .filter((s) => s.confidence < 0.8 || s.cameraLabel === '未确定')
    .map((s) => s.index + 1)
  const flagged = [...new Set([...lowConf, ...motionFlagged])].sort((a, b) => a - b)
  const notes: string[] = []
  if (depthUsedShots.length > 0) {
    notes.push(`深度辅助已用于 ${depthUsedShots.length} / ${input.snapshot.shots.length} 镜。`)
  }
  if (input.voiceAudit?.shortVoiceMissed === true) notes.push('存在短人声漏检风险，请人工复核。')
  if (input.voiceAudit?.musicFalsePositive === true) notes.push('存在背景音乐误报风险，请人工复核。')
  return {
    referenceFrames: input.snapshot.frames,
    outputFrames: input.outputFrames,
    audioSeconds: Number(input.audioSeconds.toFixed(3)),
    audioMatch: input.audioMatch,
    fileHash: input.movieHash,
    unreplacedShots,
    replacedShots,
    depthUsedShots,
    flagged,
    timing: input.timing,
    voiceAudit: input.voiceAudit,
    notes,
  }
}

function timingNotes(comparison: ReturnType<typeof compareDubTiming> | null) {
  return [
    ...(comparison?.coveredPauses?.length ? ['人声检测覆盖停顿，请复核旁白节奏。'] : []),
    ...(comparison?.possibleMisses?.length ? ['短句可能漏检，请复核原声。'] : []),
  ]
}

function reviewDubbing(
  job: ReplicaRenderJob,
  baseReview: RemakeReviewReport,
  dub: VoicePlanResult | undefined,
): RemakeReviewReport {
  const analysis = dub?.scenes[0]?.dub?.audit
  if (!analysis || !dub) return baseReview
  const evidence = job.speechEvidence?.status === 'succeeded' ? job.speechEvidence : null
  const comparison =
    analysis.vad && evidence
      ? compareDubTiming(analysis.vad.coverage, evidence.localVoice, evidence.silence)
      : null
  return {
    ...baseReview,
    dubbing: { analysis, comparison, scenes: dub.scenes.map((s) => s.audio) },
    notes: [...baseReview.notes, ...timingNotes(comparison)],
  }
}

async function cleanupAndCheck(scratch: SandboxScratch): Promise<void> {
  await cleanupSandboxScratch(scratch)
  if (existsSync(scratch.root)) {
    throw new RemakePlanError('REMAKE_PLAN_RENDER_FAILED', '临时目录未清理')
  }
}

function assertRenderedFrames(job: ReplicaRenderJob, probed: ProbedMedia): number {
  const frames = probed.video?.frameCount ?? 0
  if (frames === job.snapshot.frames) return frames
  throw new RemakePlanError(
    'REMAKE_PLAN_RENDER_FAILED',
    `输出帧数 ${frames} 与参考片 ${job.snapshot.frames} 不一致`,
  )
}

@Injectable()
export class RemakePlanRenderer {
  constructor(
    @Inject(RemakePlanPlatformService) private readonly platform: RemakePlanPlatformService,
    @Inject(PopostSpeechService) private readonly speech: PopostSpeechService,
  ) {}

  private async dub(
    job: ReplicaRenderJob,
    workDir: string,
    reference: NonNullable<import('../popost/voice-plan.ts').VoicePlanInput['reference']>,
    ctx: import('../popost/media-run.ts').MediaContext,
  ) {
    const { snapshot, scope } = job
    const { audio } = snapshot
    if (audio.sound !== 'dub') return
    if (audio.recordings.length > snapshot.shots.length)
      throw new RemakePlanError('REMAKE_PLAN_RENDER_FAILED', '配音数量超过镜头数')
    const spec: PopostSpec = {
      ...popostSpecAdapter(snapshot),
      voice: audio.voice,
      dub: { ...audio.dub, volume: audio.volume, sourceVersionId: snapshot.sourceVersionId },
      scenes: snapshot.shots.map((s, i) => ({
        heading: s.heading,
        body: s.body,
        narration: null,
        seconds: s.frames / 30,
        visualVersionId: null,
        audioVersionId: audio.recordings[i] ?? null,
      })),
    }
    const orders = new Map<number, ReturnType<SpeechOrders['find']>>()
    return planVoiceScenes({
      reference,
      spec,
      scope,
      ctx,
      workDir,
      assetsDir: workDir,
      platform: this.platform.assets,
      speech: this.speech,
      caller: this.platform.assets.callerOf(job.actor),
      snapshotDigest: job.snapshotDigest,
      orders: {
        find: (index) => orders.get(index),
        async save(index, order) {
          if (order) orders.set(index, order)
          else orders.delete(index)
        },
      },
      ...(job.signal ? { signal: job.signal } : {}),
    })
  }

  private runtimeOf(scratch: SandboxScratch) {
    const tools = resolveTools(undefined)
    const env = buildSandboxEnv({
      tmpDir: scratch.tmpDir,
      homeDir: scratch.homeDir,
      configDir: scratch.configDir,
      cacheDir: scratch.cacheDir,
    })
    const ctx = {
      deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
      env,
      deadline: Date.now() + RENDER_BUDGET_MS,
      job: createSandboxJob(scratch),
    }
    return { ctx, env }
  }

  private async prepareInputs(
    job: ReplicaRenderJob,
    scratch: SandboxScratch,
    ctx: ReturnType<RemakePlanRenderer['runtimeOf']>['ctx'],
  ) {
    const caller = this.platform.assets.callerOf(job.actor)
    const sourceDownload = await this.platform.assets.downloadInput(
      caller,
      job.snapshot.sourceVersionId,
      'POPOST_MEDIA_INVALID',
    )
    if (sha256Hex(sourceDownload.bytes) !== job.snapshot.sourceSha256) {
      throw new RemakePlanError('REMAKE_SOURCE_UNAVAILABLE', '锁定参考片源版本摘要不一致')
    }
    const rawRefPath = join(scratch.workDir, 'source-raw.mp4')
    const workingRefPath = join(scratch.workDir, 'source-30.mp4')
    await writeFile(rawRefPath, sourceDownload.bytes)
    const normalized = await normalizeWorkingVideo({
      sourcePath: rawRefPath,
      outputPath: workingRefPath,
      ctx,
    })
    const replacementFiles = new Map<number, string>()
    for (const shot of job.snapshot.shots) {
      if (shot.replacement === null) continue
      const rep = await this.platform.assets.downloadInput(
        caller,
        shot.replacement.versionId,
        'POPOST_MEDIA_INVALID',
      )
      const ext = extensionOf(rep.version.contentType, shot.replacement.kind)
      const path = join(scratch.workDir, `replacement-${shot.index}.${ext}`)
      await writeFile(path, rep.bytes)
      replacementFiles.set(shot.index, path)
    }
    return { normalized, replacementFiles, reference: { path: rawRefPath, version: sourceDownload.version } }
  }

  private async executePipeline(
    job: ReplicaRenderJob,
    access: PopostEngineAccess,
    scratch: SandboxScratch,
  ): Promise<ReplicaRenderOutcome> {
    const runtime = this.runtimeOf(scratch)
    const toolVersions = await readToolVersions(
      runtime.ctx.deps,
      runtime.env,
      TOOL_VERSION_TIMEOUT_MS,
      runtime.ctx.job,
    )
    const prepared = await this.prepareInputs(job, scratch, runtime.ctx)
    const dub = await this.dub(job, scratch.workDir, prepared.reference, runtime.ctx)
    const encoded = await renderReplicaMovie({
      ...(dub ? { voices: dub.scenes } : {}),
      snapshot: job.snapshot,
      sourceVideoPath: prepared.normalized.path,
      hasSourceAudio: prepared.normalized.hasAudio,
      replacementFiles: prepared.replacementFiles,
      workDir: scratch.workDir,
      ctx: runtime.ctx,
      ...(job.signal === undefined ? {} : { signal: job.signal }),
    })
    const probed = await probeMedia(runtime.ctx, encoded.moviePath, true)
    const outputFrames = assertRenderedFrames(job, probed)
    const checkAudio =
      job.snapshot.audio.sound === 'original' && prepared.normalized.hasAudio && job.snapshot.audio.volume > 0
    const audit = await auditRenderedMovie({
      referencePath: prepared.normalized.path,
      moviePath: encoded.moviePath,
      shots: job.snapshot.shots,
      checkAudio,
      workDir: scratch.workDir,
      ctx: runtime.ctx,
    })
    const movieHash = sha256Hex(await readFile(encoded.moviePath))
    const baseReview = buildReviewReport({
      snapshot: job.snapshot,
      depthUsedShots: encoded.depthUsedShots,
      movieHash,
      outputFrames,
      audioSeconds: probed.audio?.durationSeconds ?? 0,
      audioMatch: audit.audioMatch,
      timing: audit.timing,
      voiceAudit: job.voiceAudit,
    })
    const review = reviewDubbing(job, baseReview, dub)
    return job.kind === 'preview'
      ? previewOutcome({ job, access, pages: encoded.pages, review, toolVersions })
      : exportOutcome({
          job,
          access,
          moviePath: encoded.moviePath,
          pages: encoded.pages,
          review,
          toolVersions,
          replacementFiles: prepared.replacementFiles,
        })
  }

  async render(job: ReplicaRenderJob): Promise<ReplicaRenderOutcome> {
    const access = requirePopostEngine(job.engine)
    const scratch = await createSandboxScratch()
    let outcome: ReplicaRenderOutcome | undefined
    let failure: unknown
    try {
      outcome = await this.executePipeline(job, access, scratch)
    } catch (error) {
      failure = error
    }
    try {
      await cleanupAndCheck(scratch)
    } catch (error) {
      if (failure === undefined) failure = error
    }
    if (failure !== undefined) throw mapFailure(failure)
    if (outcome === undefined) throw new RemakePlanError('REMAKE_PLAN_RENDER_FAILED', '复刻渲染未产出结果')
    return outcome
  }
}
