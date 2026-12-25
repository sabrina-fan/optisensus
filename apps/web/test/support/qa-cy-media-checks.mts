import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Locator, Page } from '@playwright/test'
import { resolveTools } from '../../../api/src/render/engine-support.ts'
import { readProjectZip } from '../../../api/src/editor-delivery/zip.ts'

const execFileAsync = promisify(execFile)

export type QaExportItem = {
  id: string
  kind: 'video' | 'subtitle' | 'project'
  status: string
  fileName: string
  byteSize: number | null
  sha256: string | null
}

export type QaExport = {
  id: string
  revision: number
  items: QaExportItem[]
}

export type QaDownload = { fileName: string; bytes: Buffer }

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function readQaEditorExport(
  services: { apiBase: string; cookie: string; workspaceId: string },
  projectId: string,
  exportId: string,
): Promise<QaExport> {
  const base = `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${projectId}/editor`
  const response = await fetch(`${base}/exports/${exportId}`, {
    headers: { Accept: 'application/json', Cookie: services.cookie },
  })
  const text = await response.text()
  assert.equal(response.status, 200, `读取导出失败: ${text}`)
  return (JSON.parse(text) as { export: QaExport }).export
}

export async function downloadQaExportItem(
  page: Page,
  record: Locator,
  kind: 'video' | 'subtitle' | 'project',
): Promise<QaDownload> {
  const item = record.locator(`[data-testid="editor-export-item"][data-kind="${kind}"]`)
  const button = item.getByTestId('editor-export-download')
  await button.waitFor({ state: 'visible', timeout: 15000 })
  const pending = page.waitForEvent('download', { timeout: 15000 })
  await button.click()
  const download = await pending
  const path = await download.path()
  assert.ok(path, `下载 ${kind} 未产生文件`)
  return { fileName: download.suggestedFilename(), bytes: await readFile(path) }
}

type ProbedMedia = {
  video: { codec: string; width: number; height: number; frames: number; duration: number }
  audio: { codec: string; duration: number }
  duration: number
}

export async function probeQaFilm(bytes: Buffer): Promise<ProbedMedia> {
  const dir = await mkdtemp(join(tmpdir(), 'qacy-probe-'))
  try {
    const path = join(dir, 'film.mp4')
    await writeFile(path, bytes)
    const tools = resolveTools(undefined)
    const { stdout } = await execFileAsync(
      tools.ffprobePath,
      [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,codec_type,width,height,nb_frames,duration:format=duration',
        '-of',
        'json',
        path,
      ],
      { timeout: 30000 },
    )
    const parsed = JSON.parse(stdout) as {
      streams: {
        codec_name?: string
        codec_type?: string
        width?: number
        height?: number
        nb_frames?: string
        duration?: string
      }[]
      format?: { duration?: string }
    }
    const video = parsed.streams.find((stream) => stream.codec_type === 'video')
    const audio = parsed.streams.find((stream) => stream.codec_type === 'audio')
    assert.ok(video && audio, '成片必须同时包含视频流和音轨')
    return {
      video: {
        codec: String(video.codec_name),
        width: Number(video.width),
        height: Number(video.height),
        frames: Number(video.nb_frames ?? 0),
        duration: Number(video.duration ?? 0),
      },
      audio: {
        codec: String(audio.codec_name),
        duration: Number(audio.duration ?? 0),
      },
      duration: Number(parsed.format?.duration ?? 0),
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function fetchLink(locator: Locator, label: string): Promise<{ href: string; bytes: Buffer }> {
  const href = await locator.getAttribute('href')
  assert.ok(href && href.startsWith('http://127.0.0.1'), `${label} 应为本地模拟地址`)
  const response = await fetch(href)
  assert.equal(response.status, 200, `下载 ${label} 失败: ${response.status}`)
  return { href, bytes: Buffer.from(await response.arrayBuffer()) }
}

export type BookDownloads = { film: Buffer; srt: Buffer; zip: Buffer; filmHref: string }

export async function fetchBookDownloads(card: Locator): Promise<BookDownloads> {
  const film = await fetchLink(card.getByTestId('book-studio-film-link'), '图书成片')
  const srt = await fetchLink(card.getByTestId('book-studio-srt-link'), '图书字幕')
  const project = await fetchLink(card.getByTestId('book-studio-project-link'), '图书工程包')
  assert.equal(project.bytes.subarray(0, 2).toString('ascii'), 'PK')
  return { film: film.bytes, srt: srt.bytes, zip: project.bytes, filmHref: film.href }
}

type BookManifest = {
  bookId: string
  draftId: string
  revision: number
  script: string
  frames: number
  duration: number
  palette: { option: number; label: string }
  approved: { option: number; revision: number }
  locked: { frames: number; duration: number; fps: number }
}

export async function verifyBookPackage(input: {
  zipBytes: Buffer
  revision: number
  script: string
  audioBytes: Buffer
  option: number
}): Promise<{ manifest: BookManifest; members: string[]; audioBytes: Buffer; srtText: string }> {
  const members = readProjectZip(input.zipBytes)
  const names = [...members.keys()].sort()
  assert.deepEqual(names, ['audio.wav', 'data.json', 'script.txt', 'subtitles.srt'])
  for (const name of names) {
    assert.ok(!name.includes('..') && !name.startsWith('/') && !/\.log$/iu.test(name))
  }
  const manifestText = members.get('data.json')!.toString('utf8')
  for (const forbidden of ['/Users/', '/tmp/', '/var/folders/', '/opt/homebrew', 'render.log']) {
    assert.ok(!manifestText.includes(forbidden), `data.json 不应包含本机路径: ${forbidden}`)
  }
  const manifest = JSON.parse(manifestText) as BookManifest
  assert.equal(manifest.revision, input.revision)
  assert.equal(manifest.script, input.script)
  assert.equal(manifest.palette.option, input.option)
  assert.equal(manifest.approved.option, input.option)
  assert.equal(manifest.approved.revision, input.revision)
  assert.equal(manifest.frames, 252)
  assert.ok(Math.abs(manifest.duration - 8.4) < 0.05)
  assert.equal(members.get('script.txt')!.toString('utf8'), input.script)
  const srtText = members.get('subtitles.srt')!.toString('utf8')
  assert.match(srtText, /今天天气很好/u)
  const audioBytes = members.get('audio.wav')!
  assert.equal(sha256Hex(audioBytes), sha256Hex(input.audioBytes))
  return { manifest, members: names, audioBytes, srtText }
}
