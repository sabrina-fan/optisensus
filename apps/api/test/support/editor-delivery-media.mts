import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { resolveTools } from '../../src/render/engine-support.ts'
import { readProjectZip } from '../../src/editor-delivery/zip.ts'

const execFileAsync = promisify(execFile)

export type DeliveryMedia = { sourceMp4: Buffer; sourceImage: Buffer }

let mediaPromise: Promise<DeliveryMedia> | undefined

const MP4_ARGS = [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=320x568:rate=24:duration=2',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=440:sample_rate=48000:duration=2',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-pix_fmt',
  'yuv420p',
  '-c:a',
  'aac',
  '-b:a',
  '96k',
  '-ar',
  '48000',
  '-ac',
  '2',
  '-movflags',
  '+faststart',
]

const PNG_ARGS = ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x2255aa:size=320x568', '-frames:v', '1']

async function generateMedia(): Promise<DeliveryMedia> {
  const dir = await mkdtemp(join(tmpdir(), 'cy016-media-'))
  try {
    const tools = resolveTools(undefined)
    const mp4 = join(dir, 'source.mp4')
    const png = join(dir, 'replacement.png')
    await execFileAsync(tools.ffmpegPath, MP4_ARGS.concat(mp4), { timeout: 60_000 })
    await execFileAsync(tools.ffmpegPath, PNG_ARGS.concat(png), { timeout: 60_000 })
    return { sourceMp4: await readFile(mp4), sourceImage: await readFile(png) }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

export function deliveryMedia(): Promise<DeliveryMedia> {
  if (!mediaPromise) {
    mediaPromise = generateMedia().catch((error: unknown) => {
      mediaPromise = undefined
      throw error
    })
  }
  return mediaPromise
}

export function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export type VideoProbe = {
  video: { codec: string; width: number; height: number; frames: number; pixFmt: string }
  hasAudio: boolean
  duration: number
}

export async function probeVideoBytes(bytes: Buffer): Promise<VideoProbe> {
  const dir = await mkdtemp(join(tmpdir(), 'cy016-probe-'))
  try {
    const path = join(dir, 'out.mp4')
    await writeFile(path, bytes)
    const tools = resolveTools(undefined)
    const { stdout } = await execFileAsync(
      tools.ffprobePath,
      [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,codec_type,width,height,nb_frames,pix_fmt:format=duration',
        '-of',
        'json',
        path,
      ],
      { timeout: 30_000 },
    )
    const parsed = JSON.parse(stdout) as {
      streams: {
        codec_name?: string
        codec_type?: string
        width?: number
        height?: number
        nb_frames?: string
        pix_fmt?: string
      }[]
      format?: { duration?: string }
    }
    const video = parsed.streams.find((stream) => stream.codec_type === 'video')
    assert.ok(video, '成片应包含视频流')
    return {
      video: {
        codec: video.codec_name ?? '',
        width: video.width ?? 0,
        height: video.height ?? 0,
        frames: Number(video.nb_frames ?? 0),
        pixFmt: video.pix_fmt ?? '',
      },
      hasAudio: parsed.streams.some((stream) => stream.codec_type === 'audio'),
      duration: Number(parsed.format?.duration ?? 0),
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

export type PackageManifest = {
  format: string
  formatVersion: number
  editable: boolean
  project: { revision: number; exportId: string; exportedAt: string }
  sourceTask?: {
    kind: string
    id: string
    version: number
    title: string
    book?: { bookId: string; title: string; version: number; pageCount: number; coverPage: number }
  }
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

export type ExtractedPackage = {
  members: Map<string, Buffer>
  manifest: PackageManifest
  extracted: Map<string, Buffer>
}

export type ExtractInput = {
  zipBytes: Buffer
  revision: number
  exportId: string
  sourceBytes: Buffer
  replacementBytes?: Buffer
  expectedSubtitleText?: string
  sourceTask?: PackageManifest['sourceTask']
}

async function writeMembers(dir: string, members: Map<string, Buffer>): Promise<Map<string, Buffer>> {
  const extracted = new Map<string, Buffer>()
  for (const [name, bytes] of members) {
    assert.ok(!name.startsWith('/') && !name.includes('\\') && !name.includes('..'))
    assert.ok(!/\.log$|\.tmp$|render\.log|credential|secret/iu.test(name), `危险条目 ${name}`)
    const target = resolve(dir, name)
    assert.ok(target.startsWith(`${resolve(dir)}${sep}`), `条目逃出目录 ${name}`)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, bytes)
    extracted.set(name, await readFile(target))
  }
  return extracted
}

function verifyManifest(input: ExtractInput, members: Map<string, Buffer>): PackageManifest {
  assert.ok(members.has('project/project.json'))
  assert.ok(members.has('project/captions.srt'))
  const manifestText = members.get('project/project.json')!.toString('utf8')
  for (const forbidden of ['/Users/', '/tmp/', '/opt/homebrew', worktreeRoot(), 'render.log', 'secret']) {
    assert.ok(!manifestText.includes(forbidden), `清单不应包含 ${forbidden}`)
  }
  const manifest = JSON.parse(manifestText) as PackageManifest
  assert.equal(manifest.format, 'optisensus.editor-project')
  assert.equal(manifest.formatVersion, 1)
  assert.equal(manifest.editable, true)
  assert.equal(manifest.project.revision, input.revision)
  assert.equal(manifest.project.exportId, input.exportId)
  if (input.sourceTask !== undefined) assert.deepEqual(manifest.sourceTask, input.sourceTask)
  for (const asset of manifest.assets) {
    assert.ok(asset.relativePath.startsWith('assets/'))
    const member = members.get(`project/${asset.relativePath}`)
    assert.ok(member, `缺少素材条目 ${asset.relativePath}`)
    assert.equal(member.length, asset.byteSize)
    assert.equal(sha256Of(member), asset.sha256)
  }
  const sourceAsset = manifest.assets.find((asset) => asset.roles.includes('source'))
  assert.ok(sourceAsset)
  assert.equal(manifest.snapshot.source.asset.relativePath, sourceAsset.relativePath)
  assert.equal(manifest.snapshot.audio.relativePath, sourceAsset.relativePath)
  assert.equal(manifest.snapshot.audio.preserved, true)
  assert.deepEqual(members.get(`project/${sourceAsset.relativePath}`), input.sourceBytes)
  if (input.replacementBytes !== undefined) {
    const replacement = manifest.assets.find((asset) => asset.roles.includes('replacement'))
    assert.ok(replacement, '应包含替换素材')
    assert.ok(manifest.snapshot.replacements.length > 0)
    assert.equal(manifest.snapshot.replacements[0]?.asset.relativePath, replacement.relativePath)
    assert.deepEqual(members.get(`project/${replacement.relativePath}`), input.replacementBytes)
  }
  if (input.expectedSubtitleText !== undefined) {
    const srt = members.get('project/captions.srt')!.toString('utf8')
    assert.ok(srt.includes(input.expectedSubtitleText))
  }
  return manifest
}

export async function extractAndVerifyPackage(input: ExtractInput): Promise<ExtractedPackage> {
  const members = readProjectZip(input.zipBytes)
  const dir = await mkdtemp(join(tmpdir(), 'cy016-unzip-'))
  try {
    const extracted = await writeMembers(dir, members)
    const manifest = verifyManifest(input, members)
    return { members, manifest, extracted }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

function worktreeRoot(): string {
  return resolve(import.meta.dirname, '../../../..')
}
