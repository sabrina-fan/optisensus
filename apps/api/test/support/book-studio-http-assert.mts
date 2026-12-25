import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  fetchBytes,
  generateIdeas,
  selectIdea,
  studioDetailOf,
  type StudioBookDetail,
  type StudioDraftView,
  type StudioExportView,
} from './book-studio-http-client.mts'

const execFileAsync = promisify(execFile)

export function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function draftOf(book: StudioBookDetail, draftId: string): StudioDraftView {
  const draft = book.drafts.find((entry) => entry.id === draftId)
  assert.ok(draft, `缺少草稿 ${draftId}`)
  return draft
}

export function activeDraft(book: StudioBookDetail): StudioDraftView {
  const draft = book.drafts.find((entry) => entry.id === book.activeDraft) ?? book.drafts[0]
  assert.ok(draft, '缺少活动草稿')
  return draft
}

export function assertError(
  response: { status: number; body: unknown; text: string },
  status: number,
  code: string,
): void {
  assert.equal(response.status, status, response.text)
  const body = response.body as { code?: string; message?: string }
  assert.equal(body.code, code, response.text)
  assert.equal(typeof body.message, 'string')
}

type ProbeResult = {
  format: { duration: string; format_name: string }
  streams: {
    codec_type: string
    codec_name: string
    width?: number
    height?: number
    avg_frame_rate?: string
    nb_frames?: string
    duration?: string
  }[]
}

async function probeFilm(bytes: Buffer): Promise<ProbeResult> {
  const work = await mkdtemp(join(tmpdir(), 'cy011-probe-'))
  try {
    const file = join(work, 'film.mp4')
    await writeFile(file, bytes)
    const probed = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-count_frames',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      file,
    ])
    const parsed = JSON.parse(probed.stdout) as ProbeResult
    await execFileAsync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-'])
    return parsed
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

export async function verifyPlayableFilm(
  exported: StudioExportView,
  expectedRevision: number,
  expectedPalette: number,
): Promise<Buffer> {
  assert.equal(exported.revision, expectedRevision)
  assert.equal(exported.width, 1080)
  assert.equal(exported.height, 1920)
  assert.equal(exported.fps, 30)
  assert.equal(exported.frames, 252)
  assert.equal(exported.motionCheck.palette, expectedPalette)
  assert.equal(exported.motionCheck.unique, exported.motionCheck.scenes)
  assert.ok(exported.motionCheck.unique >= 1)
  assert.ok(exported.playbackUrl)
  const film = await fetchBytes(exported.playbackUrl!)
  assert.match(film.contentType, /video\/mp4/u)
  assert.equal(sha256(film.bytes), exported.sha256)
  const probed = await probeFilm(film.bytes)
  const video = probed.streams.find((stream) => stream.codec_type === 'video')
  const audio = probed.streams.find((stream) => stream.codec_type === 'audio')
  assert.ok(video && audio, '成片必须同时包含视频流与音频流')
  assert.equal(video.codec_name, 'h264')
  assert.equal(audio.codec_name, 'aac')
  assert.equal(video.width, 1080)
  assert.equal(video.height, 1920)
  assert.equal(Number(video.nb_frames), 252)
  assert.equal(video.avg_frame_rate, '30/1')
  const duration = Number(probed.format.duration)
  assert.ok(Math.abs(duration - 8.4) < 0.25, `成片时长应保持完整音频尾部：${duration}`)
  assert.ok(Number(audio.duration ?? probed.format.duration) >= 8.15, '成片音频不得被裁尾')
  await verifyExportExtras(exported)
  return film.bytes
}

async function verifyExportExtras(exported: StudioExportView): Promise<void> {
  assert.ok(exported.srtUrl && exported.projectUrl)
  const srt = await fetchBytes(exported.srtUrl!)
  assert.match(srt.bytes.toString('utf8'), /00:00:00,000 --> 00:00:06,000/u)
  const zip = await fetchBytes(exported.projectUrl!)
  assert.equal(zip.bytes.subarray(0, 4).toString('hex'), '504b0304')
  for (const name of ['data.json', 'subtitles.srt', 'audio.wav', 'script.txt']) {
    assert.ok(zip.bytes.includes(Buffer.from(name)), `工程 ZIP 应包含 ${name}`)
  }
}

export async function prepareDraft(
  ctxNow: FlowContext,
  group: SyntheticGroup,
  book: StudioBookDetail,
): Promise<StudioDraftView> {
  const generated = studioDetailOf(await generateIdeas(ctxNow, group, book.id, { mode: 'local' }))
  assert.ok(generated.ideas.length >= 1, '本地书页应生成至少一条稿件')
  const idea = generated.ideas[0]!
  const selected = studioDetailOf(await selectIdea(ctxNow, group, book.id, idea.id))
  return activeDraft(selected)
}
