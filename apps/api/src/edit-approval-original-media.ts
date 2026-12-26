import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { renderApprovalsFromEnv } from './render/config.ts'
import { resolveTools, remainingMs } from './render/engine-support.ts'
import { requireEngineExecutable } from './render/license.ts'
import { RENDER_LIMITS } from './render/recipe.ts'
import { createSandboxJob } from './render/sandbox-runtime.ts'
import { buildSandboxEnv } from './render/sandbox-policy.ts'
import { createSandboxScratch, cleanupSandboxScratch } from './render/scratch.ts'

import type { EditTimeline } from './edit-approval/types.ts'
import { invalidOriginal } from './edit-approval/original-range.ts'

export type MediaRun = {
  source: string
  input: string
  output: string
  run: (role: 'ffprobe' | 'ffmpeg', args: string[]) => Promise<Buffer>
}

export async function withOriginal<T>(bytes: Buffer, operation: (media: MediaRun) => Promise<T>) {
  requireEngineExecutable('ffmpeg', renderApprovalsFromEnv())
  const scratch = await createSandboxScratch()
  try {
    const job = createSandboxJob(scratch)
    const tools = resolveTools(undefined)
    const env = buildSandboxEnv(scratch)
    const deadline = Date.now() + RENDER_LIMITS.maxTimeoutMs
    const source = join(scratch.inputDir, 'original.mp4')
    await writeFile(source, bytes, { mode: 0o444 })
    return await operation({
      source,
      input: scratch.inputDir,
      output: join(scratch.outputDir, 'edit.mp4'),
      async run(role, args) {
        const result = await job.runCommand({
          toolRole: role,
          command: role === 'ffmpeg' ? tools.ffmpegPath : tools.ffprobePath,
          args: ['-v', 'error', ...args],
          env,
          timeoutMs: remainingMs(deadline),
          label: 'CY 原片工程',
          maxOutputBytes: 1024 * 1024,
        })
        return result.stdout
      },
    })
  } finally {
    await cleanupSandboxScratch(scratch)
  }
}

type Stream = Record<string, unknown>
function track(streams: Stream[], kind: string, codec: string) {
  const entry = streams.find((s) => s.codec_type === kind)
  if (!entry || entry.codec_name !== codec || Number(entry.start_time) !== 0) invalidOriginal()
  return entry
}
function dimensions(w: number, h: number) {
  return (
    Number.isInteger(w) &&
    Number.isInteger(h) &&
    w % 2 === 0 &&
    h % 2 === 0 &&
    w >= RENDER_LIMITS.minDimension &&
    h >= RENDER_LIMITS.minDimension &&
    w <= RENDER_LIMITS.maxWidth &&
    h <= RENDER_LIMITS.maxHeight
  )
}
function rate(value: unknown) {
  const [n, d] = String(value).split('/')
  return Number(n) / Number(d)
}
function checkTracks(video: Stream, audio: Stream, durationSeconds: number) {
  if (
    !(
      Math.abs(Number(video.duration) - durationSeconds) < 0.001 &&
      Math.abs(Number(audio.duration) - durationSeconds) < 0.05
    )
  )
    invalidOriginal()
  if (!(Number(audio.channels) >= 1 && Number(audio.channels) <= 2) || video.side_data_list) invalidOriginal()
}
function timelineOf(video: Stream, audio: Stream): EditTimeline {
  const fps = rate(video.avg_frame_rate)
  const frames = Number(video.nb_frames)
  const width = Number(video.width),
    height = Number(video.height)
  if (
    !dimensions(width, height) ||
    !Number.isInteger(fps) ||
    fps < 1 ||
    fps > 30 ||
    rate(video.r_frame_rate) !== fps
  )
    invalidOriginal()
  const durationSeconds = frames / fps
  if (!Number.isSafeInteger(frames) || frames < 1 || durationSeconds > 60) invalidOriginal()
  checkTracks(video, audio, durationSeconds)
  return { width, height, fps, frames, durationSeconds }
}

export async function probeOriginal(media: MediaRun, path = media.source) {
  const data = await media.run('ffprobe', [
    '-protocol_whitelist',
    'file',
    '-f',
    'mov',
    '-show_entries',
    'stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate,nb_frames,duration,start_time,channels:stream_side_data=rotation',
    '-of',
    'json',
    path,
  ])
  const { streams } = JSON.parse(data.toString()) as { streams: Stream[] }
  if (streams.length !== 2) invalidOriginal()
  const timeline = timelineOf(track(streams, 'video', 'h264'), track(streams, 'audio', 'aac'))
  await checkFrameTimes(media, path, timeline)
  return timeline
}

// 平均帧率不能证明逐帧时间一致。只取有界的视频包时间戳，按显示顺序检查 B 帧。
async function checkFrameTimes(media: MediaRun, path: string, timeline: EditTimeline) {
  const data = await media.run('ffprobe', [
    '-protocol_whitelist',
    'file',
    '-f',
    'mov',
    '-select_streams',
    'v:0',
    '-read_intervals',
    '%+#' + (timeline.frames + 1),
    '-show_entries',
    'packet=pts_time',
    '-of',
    'json',
    path,
  ])
  const { packets } = JSON.parse(data.toString()) as { packets: { pts_time: string }[] }
  if (packets.length !== timeline.frames) invalidOriginal()
  const times = packets.map((packet) => Number(packet.pts_time)).sort((a, b) => a - b)
  if (!times.every((time, index) => Math.abs(time - index / timeline.fps) < 0.00001)) invalidOriginal()
}
