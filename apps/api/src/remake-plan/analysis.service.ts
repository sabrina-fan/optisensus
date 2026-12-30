import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { conflict, type AnalysisWork } from './acceptance.ts'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Inject, Injectable } from '@nestjs/common'
import { resolveTools } from '../render/engine-support.ts'
import { buildSandboxEnv } from '../render/sandbox-policy.ts'
import { cleanupSandboxScratch, createSandboxScratch } from '../render/scratch.ts'
import { createSandboxJob } from '../render/sandbox-runtime.ts'
import type { ProbeResultV3 } from '../mp-003-contract.js'
import type { RemakeReferenceRecord } from '../remake-store.js'
import { applyDepthToShots, canApplyDepth, hasAppliedDepth, requireAppliedDepth } from './controls.ts'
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
  PreparedAnalysis,
  RemakeAnalysisSummary,
  RemakeDepthRef,
  RemakePlanAnalysisStatus,
  RemakePlanHttpScope,
  RemakeShot,
  RemakeSpeechAnalysisSnapshot,
  RemakeVoiceAudit,
} from './types.ts'

type AnalysisInput = {
  work?: AnalysisWork | undefined
  scope: RemakePlanHttpScope
  reference: RemakeReferenceRecord
  currentShots?: readonly RemakeShot[]
  cuts?: readonly number[]
  depthJobId?: string | null
  requireDepth: boolean
  speechProfileKey?: string
  ocrProfileKey?: string
  speechOptions?: Record<string, unknown>
}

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

function validateRequiredDepth(input: AnalysisInput, prepared?: PreparedAnalysis) {
  if (!input.depthJobId || (prepared && !prepared.depth)) {
    throw new RemakePlanError('REMAKE_DEPTH_REQUIRED', '已要求深度辅助，但缺少有效深度结果')
  }
  if (input.currentShots) requireAppliedDepth(input.currentShots.some(canApplyDepth))
  if (!prepared?.depth) return
  if (input.depthJobId !== prepared.depth.jobId) {
    throw new RemakePlanError('REMAKE_DEPTH_MISMATCH', '恢复的分镜与所选深度任务不一致')
  }
  requireAppliedDepth(prepared.depth.applied === true && hasAppliedDepth(prepared.shots))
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
  analyzed: PreparedAnalysis['analyzed']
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

function speechDraft(input: AnalysisInput, idempotencyKey: string) {
  const { sourceVersionId: objectVersion, sha256, byteSize } = input.reference
  return {
    idempotencyKey,
    source: { readGrant: { objectVersion, sha256, byteSize } },
    normalization: { sampleRate: 16000, channels: 1 } as const,
    ...(input.speechOptions === undefined ? {} : { analysis: input.speechOptions }),
  }
}

function originalRequest(input: AnalysisInput, profileKey: string, { state }: AnalysisWork) {
  if (!state.speechKey) conflict()
  // 最早的受理记录只保存键，当时唯一使用的用途是 speech.analysis。
  const purpose = state.speechRequest?.model.purpose ?? 'speech.analysis'
  const request = { ...speechDraft(input, state.speechKey), model: { purpose, profileKey, parameters: {} } }
  if (state.speechRequest && !isDeepStrictEqual(state.speechRequest, request)) conflict()
  return state.speechRequest ?? request
}

@Injectable()
export class RemakePlanAnalysisService {
  constructor(@Inject(RemakePlanPlatformService) private readonly platform: RemakePlanPlatformService) {}

  private async runOptionalSpeech(input: AnalysisInput, prepared?: PreparedAnalysis) {
    if (prepared && !prepared.analyzed.hasAudio)
      return {
        speech: null,
        voiceAudit: null,
        status: 'ready' as const,
        notes: ['参考片不含音轨，跳过人声区间分析。'],
      }
    if (input.speechProfileKey === undefined)
      return { speech: null, voiceAudit: null, status: 'ready' as const, notes: [] }
    return this.analyzeSpeech(input, input.speechProfileKey, prepared)
  }

  private async analyzeSpeech(input: AnalysisInput, profileKey: string, prepared?: PreparedAnalysis) {
    const { work } = input
    if (!work) throw new RemakePlanError('REMAKE_PLAN_ANALYSIS_CONFLICT', '缺少语音受理记录')
    const { state } = work
    const speech = state.speechKey
      ? await this.platform.recoverSpeechAnalysis(
          input.scope,
          originalRequest(input, profileKey, work),
          state.analysisId,
        )
      : await this.platform.submitSpeechAnalysis(
          input.scope,
          { ...speechDraft(input, 'remake-speech-' + randomUUID()), profileKey },
          (request) => work.checkpointSpeech(request, prepared),
        )
    if (!speech) {
      // 旧单无分镜快照时只读核对轨迹，不能为查无的原单重新下载或发起 OCR。
      if (input.requireDepth && input.depthJobId && !state.prepared) {
        const depth = await this.platform.loadDepthTrajectory(
          input.scope,
          input.reference.id,
          input.depthJobId,
        )
        requireAppliedDepth(depth.trajectory.keys.length > 0)
      }
      throw new RemakePlanError('REMAKE_PLAN_ANALYSIS_PENDING', '原分析任务待核对')
    }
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
      return { shots: input.shots, depth: null, notes: ['未启用深度捕捉，按普通复刻流程处理。'] }
    }
    const loaded = await this.platform.loadDepthTrajectory(input.scope, input.referenceId, input.depthJobId)
    if (loaded.jobId !== input.depthJobId || loaded.frameCount !== input.frames) {
      throw new RemakePlanError('REMAKE_DEPTH_MISMATCH', '深度任务或帧数与参考片不一致')
    }
    const updated = applyDepthToShots(input.shots, input.frames, loaded.trajectory, input.requireDepth)
    const applied = hasAppliedDepth(updated)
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

  private async runPipeline(
    input: AnalysisInput & {
      actor: RemakePlanHttpScope
      rawBytes: Buffer
      sourceProbe: ProbeResultV3
      scratch: Awaited<ReturnType<typeof createSandboxScratch>>
    },
  ): Promise<PreparedAnalysis> {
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
    const { shots: _shots, ...summary } = analyzed
    return {
      analyzed: summary,
      shots: ocrOut.shots,
      depth: depthOut.depth,
      notes: [...ocrOut.notes, ...depthOut.notes],
      ocrEnabled: input.ocrProfileKey !== undefined,
    }
  }

  async analyzeReference(input: AnalysisInput): Promise<ReferenceAnalysisResult> {
    // 旧受理记录没有分镜快照。也要先查原单并保存编号，再补算分镜。
    const state = input.work?.state
    if (input.requireDepth) validateRequiredDepth(input, state?.prepared)
    const recovered = state?.speechKey ? await this.runOptionalSpeech(input) : undefined
    const prepared = state?.prepared ?? (await this.prepare(input))
    const speechOut = recovered ?? (await this.runOptionalSpeech(input, prepared))
    return finalizeAnalysisResult({
      ...prepared,
      speech: speechOut.speech,
      voiceAudit: speechOut.voiceAudit,
      initialStatus: speechOut.status,
      notes: [...prepared.notes, ...speechOut.notes],
    })
  }

  private async prepare(input: AnalysisInput) {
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
