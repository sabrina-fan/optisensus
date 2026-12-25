import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import type { Locator, Page } from '@playwright/test'
import { resolveTools } from '../../../api/src/render/engine-support.ts'
import { readProjectZip } from '../../../api/src/editor-delivery/zip.ts'
import type { DeliveryWebServices } from './editor-delivery-web-services.mts'

const execFileAsync = promisify(execFile)

export type PackageSourceTask = {
  kind: string
  id: string
  version: number
  title: string
  book?: { bookId: string; title: string; version: number; pageCount: number; coverPage: number }
}

type PackageManifest = {
  format: string
  formatVersion: number
  editable: boolean
  project: { revision: number; exportId: string; exportedAt: string }
  sourceTask?: PackageSourceTask
  snapshot: {
    source: { asset: { relativePath: string; fileName: string; sha256: string } }
    audio: { relativePath: string; preserved: boolean }
    replacements: { asset: { relativePath: string; fileName: string; sha256: string } }[]
    subtitles: { fromFrame: number; toFrame: number; text: string }[]
  }
  assets: {
    assetId: string
    versionId: string
    roles: string[]
    fileName: string
    sha256: string
    byteSize: number
    relativePath: string
  }[]
}

export type ExportItemApi = {
  id: string
  kind: 'video' | 'subtitle' | 'project'
  status: string
  fileName: string
  byteSize: number | null
  sha256: string | null
}

export type ExportApi = {
  id: string
  revision: number
  items: ExportItemApi[]
}

export type DownloadedFile = { fileName: string; bytes: Buffer }

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function downloadExportItem(
  page: Page,
  record: Locator,
  kind: 'video' | 'subtitle' | 'project',
): Promise<DownloadedFile> {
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

export async function readExportApi(
  services: DeliveryWebServices,
  projectId: string,
  exportId: string,
): Promise<ExportApi> {
  const base = `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${projectId}/editor`
  const response = await fetch(`${base}/exports/${exportId}`, {
    headers: { Accept: 'application/json', Cookie: services.cookie },
  })
  const text = await response.text()
  assert.equal(response.status, 200, `读取导出记录失败: ${text}`)
  return (JSON.parse(text) as { export: ExportApi }).export
}

export function itemApiOf(exported: ExportApi, kind: ExportItemApi['kind']): ExportItemApi {
  const item = exported.items.find((candidate) => candidate.kind === kind)
  assert.ok(item, `导出记录缺少 ${kind}`)
  return item
}

export function assertDownloadMatches(
  exported: ExportApi,
  kind: ExportItemApi['kind'],
  downloaded: DownloadedFile,
): void {
  const item = itemApiOf(exported, kind)
  assert.equal(item.status, 'ready')
  assert.equal(downloaded.fileName, item.fileName)
  assert.equal(downloaded.bytes.length, item.byteSize)
  assert.equal(sha256Hex(downloaded.bytes), item.sha256)
  assert.ok(downloaded.bytes.length > 0)
}

export async function probeRenderedVideo(bytes: Buffer): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'cy016-web-probe-'))
  try {
    const path = join(dir, 'rendered.mp4')
    await writeFile(path, bytes)
    const tools = resolveTools(undefined)
    const { stdout } = await execFileAsync(
      tools.ffprobePath,
      [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,codec_type,width,height,nb_frames:format=duration',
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
      }[]
      format?: { duration?: string }
    }
    const video = parsed.streams.find((stream) => stream.codec_type === 'video')
    const audio = parsed.streams.find((stream) => stream.codec_type === 'audio')
    assert.ok(video, '成片缺少视频流')
    assert.ok(audio, '成片缺少音轨')
    assert.equal(video.codec_name, 'h264')
    assert.equal(audio.codec_name, 'aac')
    assert.equal(video.width, 320)
    assert.equal(video.height, 568)
    assert.equal(Number(video.nb_frames), 48)
    assert.equal(parsed.streams.filter((stream) => stream.codec_type === 'audio').length, 1)
    const duration = Number(parsed.format?.duration ?? 0)
    assert.ok(duration > 1.9 && duration < 2.2, `成片时长异常: ${duration}`)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

function assertRelativeMember(name: string): void {
  assert.ok(!name.startsWith('/') && !name.includes('\\') && !name.includes('..'), `非法路径 ${name}`)
  assert.ok(!/\.log$|\.tmp$|render\.log|credential|secret/iu.test(name), `危险条目 ${name}`)
  assert.ok(
    name === 'project/project.json' || name === 'project/captions.srt' || name.startsWith('project/assets/'),
    `未知条目 ${name}`,
  )
}

async function extractMembers(zipBytes: Buffer): Promise<Map<string, Buffer>> {
  const members = readProjectZip(zipBytes)
  const dir = await mkdtemp(join(tmpdir(), 'cy016-web-zip-'))
  try {
    const rootDir = resolve(dir)
    const extracted = new Map<string, Buffer>()
    for (const [name, bytes] of members) {
      assertRelativeMember(name)
      const target = resolve(dir, name)
      assert.ok(target.startsWith(`${rootDir}${sep}`), `条目逃出目录 ${name}`)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, bytes)
      extracted.set(name, await readFile(target))
    }
    return extracted
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

function assertManifestAssets(
  members: Map<string, Buffer>,
  manifest: PackageManifest,
  sourceBytes: Buffer,
  replacementBytes: Buffer | undefined,
): void {
  assert.equal(manifest.format, 'optisensus.editor-project')
  assert.equal(manifest.formatVersion, 1)
  assert.equal(manifest.editable, true)
  for (const asset of manifest.assets) {
    assert.ok(asset.relativePath.startsWith('assets/'), `素材路径应为相对路径 ${asset.relativePath}`)
    const member = members.get(`project/${asset.relativePath}`)
    assert.ok(member, `缺少素材条目 ${asset.relativePath}`)
    assert.equal(member.length, asset.byteSize)
    assert.equal(sha256Hex(member), asset.sha256)
  }
  const sourceAsset = manifest.assets.find((asset) => asset.roles.includes('source'))
  assert.ok(sourceAsset)
  assert.equal(manifest.snapshot.source.asset.relativePath, sourceAsset.relativePath)
  assert.equal(manifest.snapshot.audio.relativePath, sourceAsset.relativePath)
  assert.equal(manifest.snapshot.audio.preserved, true)
  assert.deepEqual(members.get(`project/${sourceAsset.relativePath}`), sourceBytes)
  if (replacementBytes !== undefined) {
    const replacement = manifest.assets.find((asset) => asset.roles.includes('replacement'))
    assert.ok(replacement, '工程包应包含替换素材')
    assert.ok(manifest.snapshot.replacements.length > 0)
    assert.equal(manifest.snapshot.replacements[0]?.asset.relativePath, replacement.relativePath)
    assert.deepEqual(members.get(`project/${replacement.relativePath}`), replacementBytes)
  }
}

export async function verifyPackageDownload(input: {
  zipBytes: Buffer
  revision: number
  exportId: string
  sourceBytes: Buffer
  replacementBytes?: Buffer
  expectedSubtitle: string
  sourceTask: PackageSourceTask
}): Promise<{ members: Map<string, Buffer>; manifest: PackageManifest }> {
  const members = await extractMembers(input.zipBytes)
  assert.ok(members.has('project/project.json'))
  assert.ok(members.has('project/captions.srt'))
  const manifestText = members.get('project/project.json')!.toString('utf8')
  for (const forbidden of ['/Users/', '/tmp/', '/var/folders/', '/opt/homebrew', 'render.log']) {
    assert.ok(!manifestText.includes(forbidden), `清单不应包含本机路径或日志引用: ${forbidden}`)
  }
  const manifest = JSON.parse(manifestText) as PackageManifest
  assert.equal(manifest.project.revision, input.revision)
  assert.equal(manifest.project.exportId, input.exportId)
  assert.deepEqual(manifest.sourceTask, input.sourceTask)
  assertManifestAssets(members, manifest, input.sourceBytes, input.replacementBytes)
  const srt = members.get('project/captions.srt')!.toString('utf8')
  assert.ok(srt.includes(input.expectedSubtitle), `captions.srt 应包含 ${input.expectedSubtitle}`)
  return { members, manifest }
}

export function assertSrtText(bytes: Buffer, expected: readonly string[]): void {
  const text = bytes.toString('utf8')
  for (const entry of expected) assert.ok(text.includes(entry), `SRT 应包含 ${entry}`)
  assert.match(text, /^\d+\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}\n/u)
}
