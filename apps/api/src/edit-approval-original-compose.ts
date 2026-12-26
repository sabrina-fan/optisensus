import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { OriginalBinding, SampleRange, EditTimeline } from './edit-approval/types.ts'
import { EditApprovalError } from './edit-approval/errors.ts'
import { probeOriginal, withOriginal, type MediaRun } from './edit-approval-original-media.ts'

const maxBytes = 64 * 1024 * 1024
function mismatch(): never {
  throw new EditApprovalError('EDIT_APPROVAL_RENDER_FAILED', '原片、代表段或已确认样片与渲染结果不一致')
}

function fileInput(path: string) {
  return ['-protocol_whitelist', 'file', '-f', 'mov', '-threads', '2', '-i', path]
}

function trimVideo(range: SampleRange) {
  return 'trim=start_frame=' + range.startFrame + ':end_frame=' + range.endFrame + ',setpts=PTS-STARTPTS'
}
function trimAudio(range: SampleRange) {
  return 'atrim=start=' + range.startSeconds + ':end=' + range.endSeconds + ',asetpts=PTS-STARTPTS'
}

function filters(timeline: EditTimeline, range: SampleRange, cardSeconds: number) {
  // 在原片绝对时间轴上叠加已核验的卡片，再截取样片。卡片的静音轨永不映射。
  const w = Math.floor(timeline.width / 5) * 2
  const h = Math.floor(timeline.height / 5) * 2
  return [
    '[1:v:0]scale=' +
      w +
      ':' +
      h +
      ':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,settb=AVTB,setpts=(PTS-STARTPTS)*' +
      timeline.durationSeconds / cardSeconds +
      '[card]',
    '[0:v:0][card]overlay=x=W-w:y=0:eof_action=repeat,' + trimVideo(range) + '[picture]',
    '[0:a:0]' + trimAudio(range) + '[voice]',
  ].join(';')
}

async function encode(
  media: MediaRun,
  card: Buffer,
  seconds: number,
  timeline: EditTimeline,
  range: SampleRange,
) {
  const path = join(media.input, 'card.mp4')
  await writeFile(path, card, { mode: 0o444 })
  await media.run('ffmpeg', [
    '-nostdin',
    '-xerror',
    ...fileInput(media.source),
    ...fileInput(path),
    '-filter_complex_threads',
    '1',
    '-filter_complex',
    filters(timeline, range, seconds),
    '-map',
    '[picture]',
    '-map',
    '[voice]',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '1',
    '-qp',
    '18',
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    '-fs',
    String(maxBytes),
    media.output,
  ])
  if ((await stat(media.output)).size > maxBytes) mismatch()
  const actual = await probeOriginal(media, media.output)
  const frames = range.endFrame - range.startFrame
  if (!isDeepStrictEqual(actual, { ...timeline, frames, durationSeconds: frames / timeline.fps })) mismatch()
  return actual
}

async function videoDigest(media: MediaRun, path: string, range: SampleRange) {
  const result = await media.run('ffmpeg', [
    '-nostdin',
    '-xerror',
    ...fileInput(path),
    '-an',
    '-vf',
    trimVideo(range),
    '-f',
    'hash',
    '-hash',
    'sha256',
    'pipe:1',
  ])
  if (!/^SHA256=[0-9a-f]{64}$/u.test(result.toString().trim())) mismatch()
  return result.toString()
}

async function pcm(media: MediaRun, path: string, range: SampleRange) {
  return media.run('ffmpeg', [
    '-nostdin',
    '-xerror',
    ...fileInput(path),
    '-vn',
    '-af',
    trimAudio(range),
    '-ac',
    '1',
    '-ar',
    '8000',
    '-f',
    's16le',
    'pipe:1',
  ])
}

// AAC 再编码存在量化误差。对齐解码后每 250 ms 检查波形，避免长片平均值掩盖漏声。
function compareVoice(source: Buffer, result: Buffer, seconds: number) {
  const length = Math.round(seconds * 8000) * 2
  if (Math.abs(source.length - length) > 64 || Math.abs(result.length - length) > 64) mismatch()
  const end = Math.min(source.length, result.length)
  for (let start = 0; start < end; start += 4000) {
    let energy = 0,
      error = 0
    for (let i = start; i < Math.min(end, start + 4000); i += 2) {
      const sample = source.readInt16LE(i)
      energy += sample * sample
      error += (sample - result.readInt16LE(i)) ** 2
    }
    if (error > energy * 0.08 + 4000 * 32 ** 2) mismatch()
  }
}

type OriginalJob = {
  binding: OriginalBinding
  source: Buffer
  card: Buffer
  cardSeconds: number
  approved?: Buffer
}

async function checkSection(media: MediaRun, job: OriginalJob) {
  const { sampleRange } = job.binding
  const seconds = sampleRange.endSeconds - sampleRange.startSeconds
  const local = {
    startFrame: 0,
    startSeconds: 0,
    endFrame: sampleRange.endFrame - sampleRange.startFrame,
    endSeconds: seconds,
  }
  const segment = job.approved ? sampleRange : local
  const actual = await pcm(media, media.output, segment)
  compareVoice(await pcm(media, media.source, sampleRange), actual, seconds)
  if (!job.approved) return
  const path = join(media.input, 'approved.mp4')
  await writeFile(path, job.approved, { mode: 0o444 })
  compareVoice(await pcm(media, path, local), actual, seconds)
  if ((await videoDigest(media, path, local)) !== (await videoDigest(media, media.output, sampleRange)))
    mismatch()
}

export async function composeOriginal(job: OriginalJob) {
  const { timeline, sampleRange } = job.binding
  return withOriginal(job.source, async (media) => {
    if (!isDeepStrictEqual(await probeOriginal(media), timeline)) mismatch()
    const full = {
      startFrame: 0,
      startSeconds: 0,
      endFrame: timeline.frames,
      endSeconds: timeline.durationSeconds,
    }
    const range = job.approved ? full : sampleRange
    const output = await encode(media, job.card, job.cardSeconds, timeline, range)
    await checkSection(media, job)
    if (job.approved) {
      compareVoice(
        await pcm(media, media.source, full),
        await pcm(media, media.output, full),
        full.endSeconds,
      )
    }
    return { output, bytes: await readFile(media.output) }
  })
}
