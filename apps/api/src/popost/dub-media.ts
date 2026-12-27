import { runSandboxCommand } from '../render/process.ts'
import { remainingMs } from '../render/engine-support.ts'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { analyzeDub, type Interval } from './dub-gateway.ts'
import { ffmpegRun, probeMedia } from './media-run.ts'
import { framesFor, voiceSourceOf } from './narration.ts'
import type { PlatformCaller, PlatformVersion } from '../platform-assets.client.js'
import type { MediaContext } from './media-run.ts'
import type { PopostPlatformService } from './platform.service.ts'
import type { PopostSpeechService } from './speech.service.ts'
import type { PopostHttpScope, PopostSpec } from './types.ts'
import { PopostError } from './errors.ts'

export type DubMediaInput = {
  signal?: AbortSignal
  reference?: { path: string; version: PlatformVersion }
  spec: PopostSpec
  caller: PlatformCaller
  scope: PopostHttpScope
  platform: PopostPlatformService
  speech: PopostSpeechService
  assetsDir: string
  workDir: string
  ctx: MediaContext
}

export type PreparedDub = {
  bed: string | null
  audit: Awaited<ReturnType<typeof analyzeDub>> & { hasAudio: boolean }
}
type Settings = NonNullable<PopostSpec['dub']>
function invalid(message: string): never {
  throw new PopostError('POPOST_MEDIA_INVALID', message)
}

export async function soundtrack(
  input: DubMediaInput,
  paths: string[],
  volume: number,
  coverage: Interval[],
  seconds: number,
) {
  const bed = join(input.assetsDir, 'soundtrack.wav')
  // first_pts=0 and 48 samples per frame at 48 kHz make frame n exactly
  // millisecond n. Integer comparisons include both ends without timestamp drift.
  const spans = coverage.map(({ startMs, endMs }) => `between(n,${startMs},${endMs})`)
  const gain = spans.length
    ? `asetnsamples=n=48:p=0,volume='if(${spans.join('+')},0.035,0.75)':eval=frame,`
    : ''
  const chains = paths.map(
    (_, i) => `[${i}:a:0]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo[b${i}]`,
  )
  const source = paths.length === 1 ? '[b0]' : '[b0][b1]amix=inputs=2:normalize=0,'
  chains.push(`${source}apad,atrim=end=${seconds},${gain}volume=${volume / 100}[out]`)
  await ffmpegRun(
    input.ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      ...paths.flatMap((path) => ['-i', path]),
      '-filter_complex',
      chains.join(';'),
      '-map',
      '[out]',
      '-c:a',
      'pcm_s16le',
      bed,
    ],
    '背景混音',
  )
  return bed
}

// 网关按整份素材分析，存在多条音轨或不同起点时不能猜测供应商选择。
async function checkOrigin({ ctx }: DubMediaInput, path: string) {
  const label = '核对音轨起点'
  const result = await runSandboxCommand({
    job: ctx.job,
    command: ctx.deps.ffprobePath,
    toolRole: 'ffprobe',
    env: ctx.env,
    args: [
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-show_entries',
      'stream=codec_type,start_time',
      '-of',
      'json',
      path,
    ],
    timeoutMs: remainingMs(ctx.deadline, label),
    label,
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_FAILED',
  })
  const { streams } = JSON.parse(result.stdout.toString('utf8')) as {
    streams: { codec_type: string; start_time?: string }[]
  }
  const audio = streams.filter((s) => s.codec_type === 'audio')
  if (audio.length !== 1) invalid('参考片含多条音轨，请先指定单一音轨')
  const start = Number(audio[0]!.start_time ?? 0)
  const origin = Number(streams.find((s) => s.codec_type === 'video')?.start_time ?? 0)
  if (!Number.isFinite(start - origin) || Math.abs(start - origin) > 0.01)
    invalid('音轨起点偏移超过 10 毫秒，请先对齐参考片')
}

async function controlledTracks(input: DubMediaInput, analysis: Awaited<ReturnType<typeof analyzeDub>>) {
  const paths: string[] = []
  for (const a of analysis.backgrounds) {
    const { bytes, version } = await input.platform.downloadInput(
      input.caller,
      a.platformVersionId,
      'POPOST_MEDIA_INVALID',
    )
    if (
      version.status !== 'ready' ||
      version.versionId !== a.platformVersionId ||
      version.contentType !== a.mediaType ||
      version.sha256 !== a.digest ||
      bytes.length !== a.byteSize
    )
      invalid('分离轨道版本或摘要错误')
    const path = join(input.workDir, 'background-' + paths.length + '.wav')
    await writeFile(path, bytes)
    const probe = await probeMedia(input.ctx, path)
    if (
      !probe.audio ||
      probe.formatName !== 'wav' ||
      Math.abs(probe.durationSeconds * 1000 - analysis.trackDurationMs!) > 40
    )
      invalid('分离轨道时长或格式错误')
    await checkOrigin(input, path)
    paths.push(path)
  }
  return paths
}

async function referenceFile(input: DubMediaInput, dub: Settings) {
  if (input.reference) return input.reference
  const { bytes, version } = await input.platform.downloadInput(
    input.caller,
    dub.sourceVersionId,
    'POPOST_MEDIA_INVALID',
  )
  const path = join(input.workDir, 'dub-source.input')
  await writeFile(path, bytes)
  return { path, version }
}

async function probeReference(input: DubMediaInput, dub: Settings, seconds: number, automatic: boolean) {
  const { path: raw, version } = await referenceFile(input, dub)
  if (
    version.status !== 'ready' ||
    version.versionId !== dub.sourceVersionId ||
    !/^(audio|video)\//u.test(version.contentType)
  )
    invalid('参考片版本不可用')
  const probe = await probeMedia(input.ctx, raw)
  if (Math.abs(probe.durationSeconds - seconds) > 0.04) invalid('参考片与分镜总时长不一致')
  const hasAudio = probe.audio !== null
  if (hasAudio && (dub.volume > 0 || (dub.align && automatic))) await checkOrigin(input, raw)
  return { raw, version, hasAudio, durationMs: Math.round(probe.durationSeconds * 1000) }
}

export async function prepareDub(input: DubMediaInput, dub: Settings): Promise<PreparedDub> {
  const { spec, scope } = input
  const sources = spec.scenes.map((s) => voiceSourceOf(s, spec.voice.enabled))
  if (sources.every((s) => s === 'none')) invalid('请提供配音或开启旁白')
  const seconds = spec.scenes.reduce((sum, s) => sum + framesFor(s.seconds), 0) / 30
  const automatic = sources.includes('synthesized')
  const { raw, version, hasAudio, durationMs } = await probeReference(input, dub, seconds, automatic)
  const sample = { assetVersionId: version.versionId, digest: version.sha256, mediaType: version.contentType }
  const analysis = await analyzeDub({
    ...input.speech.dubGateway(scope),
    scope,
    sample,
    trackVersion: version.versionId + ':a:0',
    deadline: input.ctx.deadline,
    durationMs,
    hasAudio,
    automatic,
    volume: dub.volume,
    settings: dub,
    ...(input.signal ? { signal: input.signal } : {}),
  })
  const audit = { ...analysis, hasAudio }
  if (!hasAudio || !dub.volume) return { bed: null, audit }
  try {
    const paths = dub.mode === 'separate' ? await controlledTracks(input, analysis) : [raw]
    const coverage = dub.mode === 'compatible' ? analysis.vad!.coverage : []
    return { bed: await soundtrack(input, paths, dub.volume, coverage, seconds), audit }
  } catch {
    invalid(dub.mode === 'separate' ? '分离背景轨不可用或不同步，请手动选择原版兼容混音' : '原版兼容混音失败')
  }
}
