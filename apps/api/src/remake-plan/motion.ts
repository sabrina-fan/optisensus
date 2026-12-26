import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProbeResultV3 } from '../mp-003-contract.js'
import { previewGeometryOf } from '../mp-003-preview.ts'
import { ffmpegRun, probeMedia, type MediaContext } from '../popost/media-run.ts'
import { RemakePlanError } from './errors.ts'
import {
  ANALYSIS_HEIGHT,
  ANALYSIS_WIDTH,
  compareShotMotion,
  detectCutsAndFlashes,
  extractPalette,
  frameAt,
  frameSeries,
  pearsonCorrelation,
  trackShotMotion,
  type DetectedCut,
} from './motion-math.ts'
import type { RemakeMotionAuditEntry, RemakeShot } from './types.ts'

export type NormalizedReference = {
  readonly path: string
  readonly width: number
  readonly height: number
  readonly frames: number
  readonly hasAudio: boolean
  readonly durationSeconds: number
}

export type AnalyzedReference = {
  readonly width: number
  readonly height: number
  readonly frames: number
  readonly hasAudio: boolean
  readonly officialCuts: number
  readonly extraCuts: number
  readonly waveform: number[]
  readonly silent: boolean
  readonly shots: RemakeShot[]
}

function normalizeArgs(sourcePath: string, outputPath: string, hasAudio: boolean): string[] {
  const audioArgs = hasAudio
    ? ['-map', '0:a:0?', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '160k']
    : []
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    sourcePath,
    '-map',
    '0:v:0',
    '-vf',
    "fps=30,scale='min(1440,iw)':'min(1440,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
    '-threads',
    '2',
    '-preset',
    'veryfast',
    '-crf',
    '17',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    ...audioArgs,
    '-movflags',
    '+faststart',
    outputPath,
  ]
}

function validV3Source(probe: ProbeResultV3): boolean {
  if (!previewGeometryOf(probe).ok) return false
  const duration = BigInt(probe.durationPts) * BigInt(probe.timeBaseNumerator)
  const base = BigInt(probe.timeBaseDenominator)
  return duration * 10n >= base * 3n && duration * 20n <= base * 3601n
}

async function sourceHasAudio(input: {
  sourcePath: string
  ctx: MediaContext
  sourceProbe?: ProbeResultV3
}): Promise<boolean> {
  if (input.sourceProbe !== undefined) {
    if (!validV3Source(input.sourceProbe)) {
      throw new RemakePlanError('REMAKE_MEDIA_INVALID', '参考片需为 0.3 至 180 秒的可解码视频')
    }
    return input.sourceProbe.hasAudio
  }
  const probe = await probeMedia(input.ctx, input.sourcePath, true)
  if (probe.video === null || probe.durationSeconds < 0.3 || probe.durationSeconds > 180.05) {
    throw new RemakePlanError('REMAKE_MEDIA_INVALID', '参考片需为 0.3 至 180 秒的可解码视频')
  }
  return probe.audio !== null
}

export async function normalizeWorkingVideo(input: {
  sourcePath: string
  outputPath: string
  ctx: MediaContext
  sourceProbe?: ProbeResultV3
}): Promise<NormalizedReference> {
  const hasAudio = await sourceHasAudio(input)
  await ffmpegRun(
    input.ctx,
    normalizeArgs(input.sourcePath, input.outputPath, hasAudio),
    '参考片时间线标准化',
  )
  const normalized = await probeMedia(input.ctx, input.outputPath, true)
  const frames = normalized.video?.frameCount ?? 0
  if (normalized.video === null || frames < 1 || frames > 5400) {
    throw new RemakePlanError('REMAKE_MEDIA_INVALID', '无法确认参考片 30fps 帧数')
  }
  return {
    path: input.outputPath,
    width: normalized.video.width,
    height: normalized.video.height,
    frames,
    hasAudio: normalized.audio !== null,
    durationSeconds: Number((frames / 30).toFixed(3)),
  }
}

export async function decodeAnalysisFrames(
  videoPath: string,
  workDir: string,
  ctx: MediaContext,
  label = '分析帧解码',
): Promise<Buffer> {
  const rawPath = join(workDir, `${label.replace(/[^A-Za-z0-9_-]/gu, '') || 'frames'}.rgb`)
  await ffmpegRun(
    ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      videoPath,
      '-vf',
      `fps=30,scale=${ANALYSIS_WIDTH}:${ANALYSIS_HEIGHT}:flags=area`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      rawPath,
    ],
    label,
  )
  return readFile(rawPath)
}

async function decodeMonoPcm(
  videoPath: string,
  workDir: string,
  name: string,
  ctx: MediaContext,
): Promise<Float32Array> {
  const pcmPath = join(workDir, `${name}.f32`)
  await ffmpegRun(
    ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      videoPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '12000',
      '-f',
      'f32le',
      pcmPath,
    ],
    '音轨波形解码',
  )
  const bytes = await readFile(pcmPath)
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
}

function summarizeWaveform(pcm: Float32Array): { waveform: number[]; silent: boolean } {
  if (pcm.length === 0) return { waveform: [], silent: true }
  const buckets = Math.min(120, pcm.length)
  const size = Math.max(1, Math.floor(pcm.length / buckets))
  const waveform: number[] = []
  let peak = 0
  for (let b = 0; b < buckets; b += 1) {
    const start = b * size
    const end = b === buckets - 1 ? pcm.length : Math.min(pcm.length, start + size)
    let sq = 0
    for (let i = start; i < end; i += 1) sq += pcm[i]! * pcm[i]!
    const rms = Number(Math.sqrt(sq / Math.max(1, end - start)).toFixed(4))
    peak = Math.max(peak, rms)
    waveform.push(rms)
  }
  return { waveform, silent: peak < 0.0004 }
}

function resolveCutList(
  detected: readonly DetectedCut[],
  frameCount: number,
  explicitCuts?: readonly number[],
): { cuts: DetectedCut[]; extraCuts: number } {
  if (explicitCuts === undefined) return { cuts: [...detected], extraCuts: detected.length }
  const byFrame = new Map(detected.map((item) => [item.frame, item]))
  const cuts: DetectedCut[] = []
  for (const frame of explicitCuts) {
    if (frame < 1 || frame >= frameCount) {
      throw new RemakePlanError('REMAKE_PLAN_INVALID_INPUT', '切点超出参考片时间线范围')
    }
    cuts.push(byFrame.get(frame) ?? { frame, start: frame, end: frame, kind: 'cut', confidence: 1 })
  }
  return { cuts, extraCuts: 0 }
}

function buildShot(input: {
  index: number
  anchor: DetectedCut
  nextFrame: number
  raw: Buffer
  diff: readonly number[]
  flashes: readonly number[]
  sourceMeta: {
    referenceId: string
    assetId: string
    sourceVersionId: string
    sourceObjectVersion: string
    sha256: string
  }
}): RemakeShot {
  const startFrame = input.anchor.frame
  const endFrame = input.nextFrame
  const probeFrame = Math.min(endFrame - 1, startFrame + Math.floor((endFrame - startFrame) * 0.55))
  const palette = extractPalette(frameAt(input.raw, probeFrame))
  const tracked = trackShotMotion(input.raw, startFrame, endFrame)
  const transitionFrames =
    input.index === 0 || input.anchor.kind === 'cut'
      ? 0
      : Math.max(2, Math.min(30, input.anchor.end - input.anchor.start))
  return {
    index: input.index,
    startFrame,
    endFrame,
    frames: endFrame - startFrame,
    transition: input.index === 0 ? 'cut' : input.anchor.kind,
    transitionFrames,
    direction: 'left',
    camera: tracked.cameraLabel === '未确定' ? 'fixed' : 'follow',
    amount: 100,
    cameraLabel: tracked.cameraLabel,
    cameraKeys: tracked.keys,
    objectKeys: tracked.keys,
    mediaKeys: null,
    activity: input.diff.slice(startFrame, endFrame),
    flashes: input.flashes.filter((f) => f >= startFrame && f < endFrame).map((f) => f - startFrame),
    color: palette.color,
    palette: palette.palette,
    confidence: input.anchor.confidence,
    ocrText: [],
    ocrBlocked: null,
    source: { kind: 'reference', ...input.sourceMeta, startFrame, endFrame },
    replacement: null,
    heading: `镜头 ${input.index + 1}`,
    body: '',
    hideText: true,
    review: {
      status: 'pending',
      note: null,
      confirmedVersion: null,
      confirmedShotDigest: null,
      reviewedByUserId: null,
      reviewedAt: null,
    },
  }
}

export async function analyzeNormalizedVideo(input: {
  video: NormalizedReference
  workDir: string
  ctx: MediaContext
  sourceMeta: {
    referenceId: string
    assetId: string
    sourceVersionId: string
    sourceObjectVersion: string
    sha256: string
  }
  explicitCuts?: readonly number[]
}): Promise<AnalyzedReference> {
  const raw = await decodeAnalysisFrames(input.video.path, input.workDir, input.ctx, 'ref-analysis')
  const decodedFrames = Math.floor(raw.length / (ANALYSIS_WIDTH * ANALYSIS_HEIGHT * 3))
  const frameCount = Math.min(input.video.frames, decodedFrames)
  if (frameCount < 1) throw new RemakePlanError('REMAKE_MEDIA_INVALID', '参考片无法解码出有效帧')
  const series = frameSeries(raw, frameCount)
  const detected = detectCutsAndFlashes(series.diff, series.bright)
  const resolved = resolveCutList(detected.cuts, frameCount, input.explicitCuts)
  if (resolved.cuts.length >= 60) {
    throw new RemakePlanError('REMAKE_MEDIA_INVALID', '识别出超过 60 镜，请分段导入参考片')
  }
  const anchors: DetectedCut[] = [
    { frame: 0, start: 0, end: 0, kind: 'cut', confidence: 1 },
    ...resolved.cuts,
  ]
  const shots = anchors.map((anchor, index) => {
    const nextFrame = index + 1 < anchors.length ? anchors[index + 1]!.frame : frameCount
    return buildShot({
      index,
      anchor,
      nextFrame,
      raw,
      diff: series.diff,
      flashes: detected.flashes,
      sourceMeta: input.sourceMeta,
    })
  })
  let waveform: number[] = []
  let silent = true
  if (input.video.hasAudio) {
    const pcm = await decodeMonoPcm(input.video.path, input.workDir, 'ref-audio', input.ctx)
    const summary = summarizeWaveform(pcm)
    waveform = summary.waveform
    silent = summary.silent
  }
  return {
    width: input.video.width,
    height: input.video.height,
    frames: frameCount,
    hasAudio: input.video.hasAudio,
    officialCuts: resolved.cuts.length,
    extraCuts: resolved.extraCuts,
    waveform,
    silent,
    shots,
  }
}

function roundHalfEven(value: number): number {
  const lower = Math.floor(value)
  return value - lower === 0.5 && lower % 2 === 0 ? lower : Math.round(value)
}

export async function extractShotMidpointPng(input: {
  video: Pick<NormalizedReference, 'path' | 'width' | 'height'>
  shot: Pick<RemakeShot, 'startFrame' | 'endFrame'>
  outputPath: string
  ctx: MediaContext
}): Promise<number> {
  const { startFrame, endFrame } = input.shot
  // Round the relative offset before adding the shot origin.
  const offset = roundHalfEven((endFrame - startFrame) * 0.55)
  const midFrame = Math.min(endFrame - 1, startFrame + offset)
  const { width, height, path } = input.video
  const scale = Math.min(1, 840 / Math.max(width, height))
  const targetWidth = Math.max(1, roundHalfEven(width * scale))
  const targetHeight = Math.max(1, roundHalfEven(height * scale))
  await ffmpegRun(
    input.ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      (midFrame / 30).toFixed(6),
      '-i',
      path,
      '-vf',
      `scale=${targetWidth}:${targetHeight}:flags=area`,
      '-frames:v',
      '1',
      '-update',
      '1',
      input.outputPath,
    ],
    '抽取镜头关键帧',
  )
  return Math.round((midFrame / 30) * 1000)
}

export async function auditRenderedMovie(input: {
  referencePath: string
  moviePath: string
  shots: readonly RemakeShot[]
  checkAudio: boolean
  workDir: string
  ctx: MediaContext
}): Promise<{ timing: RemakeMotionAuditEntry[]; audioMatch: number | null }> {
  const raw = await decodeAnalysisFrames(input.moviePath, input.workDir, input.ctx, 'out-audit')
  const count = Math.floor(raw.length / (ANALYSIS_WIDTH * ANALYSIS_HEIGHT * 3))
  const series = frameSeries(raw, count)
  const timing = compareShotMotion(input.shots, series.diff)
  let audioMatch: number | null = null
  if (input.checkAudio) {
    const refPcm = await decodeMonoPcm(input.referencePath, input.workDir, 'audit-ref', input.ctx)
    const outPcm = await decodeMonoPcm(input.moviePath, input.workDir, 'audit-out', input.ctx)
    audioMatch = pearsonCorrelation(refPcm, outPcm)
  }
  return { timing, audioMatch }
}
