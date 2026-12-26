import type { AnalysisWork } from './acceptance.ts'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Inject, Injectable } from '@nestjs/common'
import { resolveTools } from '../render/engine-support.ts'
import { buildSandboxEnv } from '../render/sandbox-policy.ts'
import { cleanupSandboxScratch, createSandboxScratch } from '../render/scratch.ts'
import { createSandboxJob } from '../render/sandbox-runtime.ts'
import type { ProbeResultV3 } from '../mp-003-contract.js'
import type { RemakeReferenceRecord } from '../remake-store.js'
import { applyDepthToShots } from './controls.ts'
import { RemakePlanError } from './errors.ts'
import {
  analyzeNormalizedVideo,
  extractShotMidpointPng,
  normalizeWorkingVideo,
  type NormalizedReference,
} from './motion.ts'
import { RemakePlanPlatformService } from './platform.service.ts'
import { auditSpeechAnalysis } from './voice-audit.ts'
import type {
  RemakeAnalysisSummary,
  RemakeDepthRef,
  RemakePlanAnalysisStatus,
  RemakePlanHttpScope,
  RemakeShot,
  RemakeSpeechAnalysisSnapshot,
  RemakeVoiceAudit,
} from './types.ts'

export type ReferenceAnalysisResult = {
  readonly width: number
  readonly height: number
  readonly frames: number
  readonly durationSeconds: number
  readonly shots: RemakeShot[]
  readonly depth: RemakeDepthRef | null
  readonly analysisStatus: RemakePlanAnalysisStatus
  readonly activeAnalysisId: string | null
  readonly analysis: RemakeAnalysisSummary
}

function buildMediaCtx(scratch: Awaited<ReturnType<typeof createSandboxScratch>>) {
  const tools = resolveTools(undefined)
  const env = buildSandboxEnv({
    tmpDir: scratch.tmpDir,
    homeDir: scratch.homeDir,
    configDir: scratch.configDir,
    cacheDir: scratch.cacheDir,
  })
  return {
    deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
    env,
    deadline: Date.now() + 90_000,
    job: createSandboxJob(scratch),
  }
}

function finalizeAnalysisResult(input: {
  analyzed: Awaited<ReturnType<typeof analyzeNormalizedVideo>>
  shots: RemakeShot[]
  depth: RemakeDepthRef | null
  speech: RemakeSpeechAnalysisSnapshot | null
  voiceAudit: RemakeVoiceAudit | null
  initialStatus: RemakePlanAnalysisStatus
  ocrEnabled: boolean
  notes: string[]
}): ReferenceAnalysisResult {
  const { analyzed, shots, depth, speech, voiceAudit, notes } = input
  let analysisStatus = input.initialStatus
  if (shots.some((s) => s.cameraLabel === '未确定' || s.confidence < 0.8)) {
    if (analysisStatus === 'ready') analysisStatus = 'flagged'
    notes.push('部分镜头运镜未确定或切点置信度偏低，已标记复核。')
  }
  return {
    width: analyzed.width,
    height: analyzed.height,
    frames: analyzed.frames,
    durationSeconds: Number((analyzed.frames / 30).toFixed(3)),
    shots,
    depth,
    analysisStatus,
    activeAnalysisId: speech?.analysisId ?? null,
    analysis: {
      frames: analyzed.frames,
      fps: 30,
      width: analyzed.width,
      height: analyzed.height,
      officialCuts: analyzed.officialCuts,
      extraCuts: analyzed.extraCuts,
      shotCount: shots.length,
      ocrEnabled: input.ocrEnabled,
      depthJobId: depth?.jobId ?? null,
      depthApplied: depth?.applied === true,
      sound: {
        hasAudio: analyzed.hasAudio,
        silent: analyzed.silent,
        waveform: analyzed.waveform,
        speech,
        voiceAudit,
      },
      notes,
    },
  }
}

@Injectable()
export class RemakePlanAnalysisService {
  constructor(@Inject(RemakePlanPlatformService) private readonly platform: RemakePlanPlatformService) {}

  private async runOptionalSpeech(input: {
    work?: AnalysisWork | undefined
    actor: RemakePlanHttpScope
    reference: RemakeReferenceRecord
    hasAudio: boolean
    speechProfileKey?: string
    speechOptions?: Record<string, unknown>
  }): Promise<{
    speech: RemakeSpeechAnalysisSnapshot | null
    voiceAudit: RemakeVoiceAudit | null
    status: RemakePlanAnalysisStatus
    notes: string[]
  }> {
    if (!input.hasAudio)
      return {
        speech: null,
        voiceAudit: null,
        status: 'ready',
        notes: ['参考片不含音轨，跳过人声区间分析。'],
      }
    if (input.speechProfileKey === undefined)
      return { speech: null, voiceAudit: null, status: 'ready', notes: [] }
    const { work } = input
    if (!work) throw new RemakePlanError('REMAKE_PLAN_ANALYSIS_CONFLICT', '缺少语音受理记录')
    // MP-006 only supports GET by analysis ID. A caller resuming a lost POST
    // must replay its original scoped key, never the expired read grant.
    const key = await work.speechKey()
    const speech = work.state.analysisId
      ? await this.platform.getSpeechAnalysis(input.actor, work.state.analysisId)
      : await this.platform.submitSpeechAnalysis({
          actor: input.actor,
          sourceVersionId: input.reference.sourceVersionId,
          sha256: input.reference.sha256,
          byteSize: input.reference.byteSize,
          profileKey: input.speechProfileKey,
          idempotencyKey: key,
          ...(input.speechOptions === undefined ? {} : { analysisOptions: input.speechOptions }),
        })
    if (!work.state.analysisId) {
      work.state.analysisId = speech.analysisId
      await work.save()
    }
    return this.speechOutcome(speech)
  }

  private speechOutcome(speech: RemakeSpeechAnalysisSnapshot) {
    if (speech.status === 'failed' || speech.status === 'cancelled') {
      return {
        speech,
        voiceAudit: null,
        status: speech.status,
        notes: [speech.status === 'failed' ? '人声区间分析失败。' : '人声区间分析已取消。'],
      }
    }
    if (speech.status !== 'succeeded') {
      return {
        speech,
        voiceAudit: null,
        status: 'analyzing' as const,
        notes: ['已提交 MP-006-V 人声区间分析，等待结果协调。'],
      }
    }
    const voiceAudit = auditSpeechAnalysis(speech)
    return {
      speech,
      voiceAudit,
      status: voiceAudit.reviewRequired ? ('flagged' as const) : ('ready' as const),
      notes: [...voiceAudit.notes],
    }
  }

  private async runOptionalOcr(input: {
    work?: AnalysisWork | undefined
    actor: RemakePlanHttpScope
    profileKey: string | undefined
    video: NormalizedReference
    shots: RemakeShot[]
    workDir: string
    ctx: ReturnType<typeof buildMediaCtx>
  }): Promise<{ shots: RemakeShot[]; notes: string[] }> {
    if (input.profileKey === undefined) return { shots: input.shots, notes: ['未启用 OCR 字幕识别。'] }
    if (!input.work) throw new RemakePlanError('REMAKE_PLAN_ANALYSIS_CONFLICT', '缺少 OCR 受理记录')
    const nextShots: RemakeShot[] = []
    const notes: string[] = []
    for (const shot of input.shots) {
      const pngPath = join(input.workDir, `ocr-${shot.index}.png`)
      const frameTimeMs = await extractShotMidpointPng({
        video: input.video,
        shot,
        outputPath: pngPath,
        ctx: input.ctx,
      })
      const pngBytes = await readFile(pngPath)
      const ocr = await this.platform.runOcrOnFrame({
        actor: input.actor,
        pngBytes,
        fileName: `remake-ocr-${shot.index}.png`,
        frameTimeMs,
        profileKey: input.profileKey,
        work: input.work,
        index: shot.index,
      })
      if (ocr.blocked !== null) notes.push(`第 ${shot.index + 1} 镜 OCR 阻断：${ocr.blocked}`)
      nextShots.push({ ...shot, ocrText: ocr.lines, ocrBlocked: ocr.blocked })
    }
    return { shots: nextShots, notes }
  }

  private async applyOptionalDepth(input: {
    scope: RemakePlanHttpScope
    referenceId: string
    frames: number
    shots: RemakeShot[]
    depthJobId: string | null | undefined
    requireDepth: boolean
  }): Promise<{ shots: RemakeShot[]; depth: RemakeDepthRef | null; notes: string[] }> {
    if (input.depthJobId === undefined || input.depthJobId === null) {
      if (input.requireDepth) {
        throw new RemakePlanError('REMAKE_DEPTH_REQUIRED', '已明确要求深度辅助，但未提供有效深度任务')
      }
      return { shots: input.shots, depth: null, notes: ['未启用深度捕捉，按普通复刻流程处理。'] }
    }
    const loaded = await this.platform.loadDepthTrajectory(input.scope, input.referenceId, input.depthJobId)
    if (loaded.frameCount !== input.frames) {
      throw new RemakePlanError('REMAKE_DEPTH_MISMATCH', '深度任务帧数与参考片不一致')
    }
    const updated = applyDepthToShots(input.shots, input.frames, loaded.trajectory)
    const applied = updated.some((shot) => shot.mediaKeys !== null)
    return {
      shots: updated,
      depth: {
        jobId: loaded.jobId,
        trackedFrames: loaded.trajectory.trackedFrames,
        cameraCompensated: loaded.trajectory.cameraCompensated,
        applied,
      },
      notes: [applied ? '已应用 IC-016 深度前景轨迹辅助。' : '深度轨迹跟踪不足，保留分镜运镜。'],
    }
  }

  private async analyzeMedia(input: {
    reference: RemakeReferenceRecord
    cuts?: readonly number[]
    rawBytes: Buffer
    sourceProbe: ProbeResultV3
    scratch: Awaited<ReturnType<typeof createSandboxScratch>>
    ctx: ReturnType<typeof buildMediaCtx>
  }) {
    const rawPath = join(input.scratch.workDir, 'source.input.mp4')
    await writeFile(rawPath, input.rawBytes)
    const video = await normalizeWorkingVideo({
      sourcePath: rawPath,
      outputPath: join(input.scratch.workDir, 'source-30.mp4'),
      ctx: input.ctx,
      sourceProbe: input.sourceProbe,
    })
    const { id: referenceId, assetId, sourceVersionId, sourceObjectVersion, sha256 } = input.reference
    const analyzed = await analyzeNormalizedVideo({
      video,
      workDir: input.scratch.workDir,
      ctx: input.ctx,
      sourceMeta: { referenceId, assetId, sourceVersionId, sourceObjectVersion, sha256 },
      ...(input.cuts === undefined ? {} : { explicitCuts: input.cuts }),
    })
    return { video, analyzed }
  }

  private async runPipeline(input: {
    work?: AnalysisWork | undefined
    actor: RemakePlanHttpScope
    scope: RemakePlanHttpScope
    reference: RemakeReferenceRecord
    cuts?: readonly number[]
    depthJobId?: string | null
    requireDepth: boolean
    speechProfileKey?: string
    ocrProfileKey?: string
    speechOptions?: Record<string, unknown>
    rawBytes: Buffer
    sourceProbe: ProbeResultV3
    scratch: Awaited<ReturnType<typeof createSandboxScratch>>
  }): Promise<ReferenceAnalysisResult> {
    const ctx = buildMediaCtx(input.scratch)
    const { video, analyzed } = await this.analyzeMedia({
      reference: input.reference,
      rawBytes: input.rawBytes,
      sourceProbe: input.sourceProbe,
      scratch: input.scratch,
      ctx,
      ...(input.cuts === undefined ? {} : { cuts: input.cuts }),
    })
    const depthOut = await this.applyOptionalDepth({
      scope: input.scope,
      referenceId: input.reference.id,
      frames: analyzed.frames,
      shots: analyzed.shots,
      depthJobId: input.depthJobId,
      requireDepth: input.requireDepth,
    })
    const ocrOut = await this.runOptionalOcr({
      work: input.work,
      actor: input.actor,
      profileKey: input.ocrProfileKey,
      video,
      shots: depthOut.shots,
      workDir: input.scratch.workDir,
      ctx,
    })
    const speechOut = await this.runOptionalSpeech({
      work: input.work,
      actor: input.actor,
      reference: input.reference,
      hasAudio: analyzed.hasAudio,
      ...(input.speechProfileKey === undefined ? {} : { speechProfileKey: input.speechProfileKey }),
      ...(input.speechOptions === undefined ? {} : { speechOptions: input.speechOptions }),
    })
    return finalizeAnalysisResult({
      analyzed,
      shots: ocrOut.shots,
      depth: depthOut.depth,
      speech: speechOut.speech,
      voiceAudit: speechOut.voiceAudit,
      initialStatus: speechOut.status,
      ocrEnabled: input.ocrProfileKey !== undefined,
      notes: [...ocrOut.notes, ...depthOut.notes, ...speechOut.notes],
    })
  }

  async analyzeReference(input: {
    work?: AnalysisWork | undefined
    scope: RemakePlanHttpScope
    reference: RemakeReferenceRecord
    cuts?: readonly number[]
    depthJobId?: string | null
    requireDepth: boolean
    speechProfileKey?: string
    ocrProfileKey?: string
    speechOptions?: Record<string, unknown>
  }): Promise<ReferenceAnalysisResult> {
    const actor: RemakePlanHttpScope = input.scope
    const sourceProbe = await this.platform.probeSource(actor, input.reference)
    const downloaded = await this.platform.assets.downloadInput(
      this.platform.assets.callerOf(actor),
      input.reference.sourceVersionId,
      'POPOST_MEDIA_INVALID',
    )
    const scratch = await createSandboxScratch()
    try {
      return await this.runPipeline({
        ...input,
        actor,
        rawBytes: downloaded.bytes,
        sourceProbe,
        scratch,
      })
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
    }
  }
}
