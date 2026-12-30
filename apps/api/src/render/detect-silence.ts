import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { renderApprovalsFromEnv } from './config.ts'
import { remainingMs, resolveTools } from './engine-support.ts'
import { renderFail } from './errors.ts'
import { requireEngineExecutable } from './license.ts'
import { buildSandboxEnv } from './sandbox-policy.ts'
import { createSandboxJob } from './sandbox-runtime.ts'
import { cleanupSandboxScratch, createSandboxScratch } from './scratch.ts'

type Settings = { noiseDb: number; minDurationMs: number }
type Interval = { beginMs: number; endMs: number }

// 探测与解码都只允许独立媒体容器，避免播放列表、拼接脚本再打开其他路径。
const inputOptions = [
  '-v',
  'error',
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  'wav,mp3,flac,ogg,aac,aiff,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mpeg',
  '-threads',
  '1',
]

function validate(bytes: Buffer, settings: Settings) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) renderFail('RENDER_AUDIO_INVALID', '缺少音视频数据')
  if (
    !Number.isFinite(settings.noiseDb) ||
    settings.noiseDb < -80 ||
    settings.noiseDb > -10 ||
    !Number.isInteger(settings.minDurationMs) ||
    settings.minDurationMs < 50 ||
    settings.minDurationMs > 60_000
  )
    renderFail('INVALID_INPUT', '静音阈值或时长超出允许范围')
}

function decodedDuration(progress: string) {
  const us = progress
    .match(/^out_time_us=(\d+)$/gm)
    ?.at(-1)
    ?.split('=')[1]
  const durationMs = Math.round(Number(us) / 1000)
  if (!progress.endsWith('progress=end') || !Number.isSafeInteger(durationMs) || durationMs <= 0)
    renderFail('RENDER_AUDIO_INVALID', '无法取得解码音轨时长')
  return durationMs
}

function eventTime(value: string, durationMs: number) {
  const time = Math.round(Number(value) * 1000)
  if (!Number.isSafeInteger(time) || time < 0 || time > durationMs)
    renderFail('RENDER_OUTPUT_INVALID', '静音时间越界')
  return time
}

function intervalsOf(output: Buffer, durationMs: number) {
  const intervals: Interval[] = []
  let previousEnd = 0
  let beginMs: number | undefined
  for (const line of output.toString('utf8').split('\n')) {
    const match = /^lavfi\.silence_(start|end)=(.+)$/u.exec(line)
    if (!match) continue
    const time = eventTime(match[2]!, durationMs)
    if (match[1] === 'start') {
      if (beginMs !== undefined || time < previousEnd) renderFail('RENDER_OUTPUT_INVALID', '静音区间重叠')
      beginMs = time
    } else {
      if (beginMs === undefined || time <= beginMs) renderFail('RENDER_OUTPUT_INVALID', '静音区间不完整')
      intervals.push({ beginMs, endMs: time })
      previousEnd = time
      beginMs = undefined
    }
  }
  // 文件结尾没有下一帧携带 silence_end。
  if (beginMs !== undefined) intervals.push({ beginMs, endMs: durationMs })
  return intervals
}

function filter({ noiseDb, minDurationMs }: Settings, rate: number) {
  // 限制单帧长度，避免同帧的多次起止覆盖同名元数据。沙箱 stderr 仅保留末尾，区间走 stdout。
  const samples = Math.min(1024, Math.floor((rate * minDurationMs) / 1000))
  return [
    'asetnsamples=n=' + samples + ':p=0',
    'asetpts=N/SR/TB',
    'ametadata=mode=delete',
    'silencedetect=noise=' + noiseDb + 'dB:d=' + minDurationMs + 'ms',
    'ametadata=mode=print:file=-',
  ].join(',')
}

function detectionArgs(path: string, audioFilter: string) {
  return [
    ...inputOptions,
    '-nostdin',
    '-xerror',
    '-abort_on',
    'empty_output',
    '-nostats',
    '-progress',
    'pipe:2',
    '-i',
    path,
    '-map',
    '0:a:0',
    '-vn',
    '-filter_threads',
    '1',
    '-af',
    audioFilter,
    '-f',
    'null',
    '-',
  ]
}

// 调用方负责授权、版本核对与下载限额。只返回原始静音区间，裁切和复核由各工作台决定。
export async function detectSilence(
  bytes: Buffer,
  settings: Settings,
): Promise<{ durationMs: number; intervals: Interval[] }> {
  const options = { noiseDb: settings?.noiseDb, minDurationMs: settings?.minDurationMs }
  validate(bytes, options)
  requireEngineExecutable('ffmpeg', renderApprovalsFromEnv())
  const deadline = Date.now() + 60_000
  const scratch = await createSandboxScratch()
  try {
    const job = createSandboxJob(scratch)
    const tools = resolveTools(undefined)
    const env = buildSandboxEnv(scratch)
    const path = join(scratch.inputDir, 'media')
    await writeFile(path, bytes, { flag: 'wx', mode: 0o400 })
    const probe = await job.runCommand({
      command: tools.ffprobePath,
      toolRole: 'ffprobe',
      env,
      args: [
        ...inputOptions,
        '-select_streams',
        'a:0',
        '-show_entries',
        'stream=sample_rate',
        '-of',
        'csv=p=0',
        path,
      ],
      timeoutMs: remainingMs(deadline),
      maxOutputBytes: 4096,
      label: '音轨探测',
      failureCode: 'RENDER_AUDIO_INVALID',
    })
    const rate = Number(probe.stdout.toString().trim())
    if (!Number.isSafeInteger(rate) || rate <= 0) renderFail('RENDER_AUDIO_INVALID', '缺少有效音轨')
    const result = await job.runCommand({
      command: tools.ffmpegPath,
      toolRole: 'ffmpeg',
      env,
      args: detectionArgs(path, filter(options, rate)),
      timeoutMs: remainingMs(deadline),
      maxOutputBytes: 1024 * 1024,
      label: '静音检测',
      failureCode: 'RENDER_AUDIO_INVALID',
    })
    const durationMs = decodedDuration(result.stderr)
    return { durationMs, intervals: intervalsOf(result.stdout, durationMs) }
  } finally {
    await cleanupSandboxScratch(scratch)
  }
}
