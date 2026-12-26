import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildSvrRun, type BuildOutcome } from '../src/hypit/build.ts'
import { exportHypitPackage, type ExportResult } from '../src/hypit/export.ts'
import { createImportContext } from '../src/imports/context.ts'
import { readZipArchive } from '../src/imports/zip.ts'
import {
  chromiumPathForTests,
  copyProject,
  ffmpegPathForTests,
  ffprobePathForTests,
  ffprobeStreams,
  grayStats,
  parseRational,
  tempDir,
} from './support/hypit-fixtures.mts'

// 仅合成模板在受控测试进程内渲染，生产仍须显式选择隔离驱动。
process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
const CHROMIUM = chromiumPathForTests()
const FFMPEG = ffmpegPathForTests()
const FFPROBE = ffprobePathForTests()
const LOWER_CARD_CROP = '547:333:86:666'
const CAPTION_CROP = '440:80:140:10'

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function renderOptions(projectDir: string, outputPath: string) {
  return {
    projectDir,
    outputPath,
    chromiumPath: CHROMIUM,
    ffmpegPath: FFMPEG,
    ffprobePath: FFPROBE,
    timeoutMs: 120_000,
  }
}

function expectBuildSuccess(outcome: BuildOutcome): asserts outcome is Extract<BuildOutcome, { ok: true }> {
  if (!outcome.ok) assert.fail(`构建失败：${outcome.diagnostic.code} ${outcome.diagnostic.message}`)
}

function verifyOutputSpecs(outcome: Extract<BuildOutcome, { ok: true }>, expectedSha?: string): void {
  const output = outcome.output
  assert.equal(output.width, 720)
  assert.equal(output.height, 1280)
  assert.equal(output.frameRate, 30)
  assert.equal(output.frameCount, 150)
  assert.equal(output.durationSeconds, 5)
  assert.equal(output.hasAudio, true)
  assert.ok(output.bytes > 1000)
  const bytes = readFileSync(output.path)
  assert.equal(sha256(bytes), output.sha256)
  if (expectedSha !== undefined) assert.equal(output.sha256, expectedSha)
  const streams = ffprobeStreams(output.path)
  const video = streams.find((stream) => stream.codec_type === 'video')
  const audio = streams.find((stream) => stream.codec_type === 'audio')
  assert.ok(video !== undefined && audio !== undefined)
  assert.equal(video.codec_name, 'h264')
  assert.equal(video.width, 720)
  assert.equal(video.height, 1280)
  assert.equal(video.avg_frame_rate, '30/1')
  assert.equal(video.nb_frames, '150')
  assert.equal(parseRational(video.avg_frame_rate), 30)
  assert.equal(audio.codec_name, 'aac')
  assert.equal(audio.sample_rate, '48000')
  assert.equal(audio.channels, 2)
  assert.equal(outcome.build.result.state, 'succeeded')
  assert.equal(outcome.build.result.outputCount, 1)
  assert.deepEqual(outcome.build.targets, ['final.video'])
}

function verifyChineseFont(outcome: Extract<BuildOutcome, { ok: true }>): void {
  assert.ok(outcome.output.chineseFontFamily.length > 0)
  assert.ok(outcome.output.chineseFonts.length > 0)
  if (process.platform === 'linux') {
    assert.match(outcome.output.chineseFontFamily, /Noto|CJK/u)
  }
  const caption = grayStats(outcome.output.path, 2, CAPTION_CROP)
  assert.ok(caption.bright > 20, `字幕区应包含中文字形像素，实际 ${caption.bright}`)
}

test('渲染对照 A 与 B：720×1280 30fps 150 帧 5 秒、中文字体与下方卡片差异', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  const onePath = join(tmp, 'one-clip.mp4')
  const twoPath = join(tmp, 'two-tracks.mp4')
  const one = await buildSvrRun(join(projectDir, 'one-clip.svrun'), renderOptions(projectDir, onePath))
  expectBuildSuccess(one)
  verifyOutputSpecs(one)
  verifyChineseFont(one)
  const two = await buildSvrRun(join(projectDir, 'two-tracks.svrun'), renderOptions(projectDir, twoPath))
  expectBuildSuccess(two)
  verifyOutputSpecs(two)
  verifyChineseFont(two)
  assert.notEqual(one.output.sha256, two.output.sha256)
  const lowerOne = grayStats(onePath, 2, LOWER_CARD_CROP)
  const lowerTwo = grayStats(twoPath, 2, LOWER_CARD_CROP)
  assert.equal(lowerOne.count, 547 * 333)
  assert.ok(lowerOne.stddev < 5, `对照 A 下方卡片区应接近空白，实际 ${lowerOne.stddev}`)
  assert.ok(lowerTwo.stddev > 15, `对照 B 下方卡片区应明显有内容，实际 ${lowerTwo.stddev}`)
  assert.ok(lowerTwo.stddev - lowerOne.stddev > 10)
})

const REQUIRED_EXPORT_MEMBERS = [
  'manifest.json',
  'output/final.mp4',
  'project/one-clip.svrun',
  'project/one-clip.svml',
  'project/recipes.svs',
  'project/rounded.png',
  'project/hypit.runtime.json',
] as const

type ParsedManifest = {
  format?: string
  app?: string
  tool?: { compatibility?: string; internalUseOnly?: boolean; licenseNotice?: string }
  targets?: string[]
  video?: { path?: string; sha256?: string; bytes?: number }
  project?: { path: string; sha256: string; bytes: number }[]
}

function verifyArchiveEntries(members: Map<string, Buffer>, entries: readonly string[]): void {
  assert.deepEqual([...members.keys()].sort(), [...entries].sort())
  for (const name of REQUIRED_EXPORT_MEMBERS) {
    assert.ok(members.has(name), `缺少归档成员 ${name}`)
  }
}

function parseManifest(members: Map<string, Buffer>): ParsedManifest {
  const raw = members.get('manifest.json')
  assert.ok(raw !== undefined, '缺少 manifest.json')
  return JSON.parse(raw.toString('utf8')) as ParsedManifest
}

function verifyManifestTool(tool: ParsedManifest['tool']): void {
  assert.ok(tool !== undefined)
  assert.equal(tool.compatibility, '@hypit/hypit 0.3.8 CLI surface')
  assert.equal(tool.internalUseOnly, true)
  assert.match(tool.licenseNotice ?? '', /Hypit\.AI/u)
}

function verifyManifest(manifest: ParsedManifest, builtSha: string, builtBytes: number): void {
  assert.equal(manifest.format, 'hypit.export@1')
  assert.equal(manifest.app, 'infinite-canvas')
  verifyManifestTool(manifest.tool)
  assert.deepEqual(manifest.targets, ['final.video'])
  assert.equal(manifest.video?.sha256, builtSha)
  assert.equal(manifest.video?.bytes, builtBytes)
  const project = manifest.project ?? []
  assert.ok(project.some((entry) => entry.path === 'project/one-clip.svml'))
}

function verifyExportedZip(
  zipPath: string,
  exported: ExportResult,
  builtSha: string,
  builtBytes: number,
): void {
  assert.equal(exported.path, zipPath)
  assert.ok(existsSync(zipPath))
  const archive = readFileSync(zipPath)
  assert.equal(sha256(archive), exported.sha256)
  assert.equal(archive.length, exported.bytes)
  const context = createImportContext(new Map(), false)
  const members = readZipArchive(archive, context)
  assert.deepEqual(context.findings, [])
  verifyArchiveEntries(members, exported.entries)
  verifyManifest(parseManifest(members), builtSha, builtBytes)
  const video = members.get('output/final.mp4')
  assert.ok(video !== undefined)
  assert.equal(sha256(video), builtSha)
}

test('导出包包含成片、项目源、摘要清单与内部许可声明', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  const videoPath = join(tmp, 'one-clip.mp4')
  const built = await buildSvrRun(join(projectDir, 'one-clip.svrun'), renderOptions(projectDir, videoPath))
  expectBuildSuccess(built)
  const zipPath = join(tmp, 'export', 'hypit-export.zip')
  const exported = await exportHypitPackage({
    projectDir,
    runFile: join(projectDir, 'one-clip.svrun'),
    outputMp4: videoPath,
    outputZip: zipPath,
  })
  assert.equal(exported.ok, true)
  if (!exported.ok) return
  verifyExportedZip(zipPath, exported, built.output.sha256, built.output.bytes)
})

test('缺依赖、超时与编译失败返回诊断，不发布残片也不覆盖旧文件', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  const outDir = join(tmp, 'out')
  const output = join(outDir, 'failed.mp4')
  const missingChromium = await buildSvrRun(join(projectDir, 'one-clip.svrun'), {
    ...renderOptions(projectDir, output),
    chromiumPath: '/nonexistent/hypit-chromium',
  })
  assert.equal(missingChromium.ok, false)
  if (!missingChromium.ok) {
    assert.equal(missingChromium.diagnostic.code, 'DEPENDENCY_MISSING')
    assert.equal(missingChromium.build.result.state, 'failed')
    assert.equal(missingChromium.build.result.outputCount, 0)
  }
  assert.equal(existsSync(output), false)
  assert.deepEqual(readdirSync(outDir), [])
  const missingFfmpeg = await buildSvrRun(join(projectDir, 'one-clip.svrun'), {
    ...renderOptions(projectDir, output),
    ffmpegPath: '/nonexistent/hypit-ffmpeg',
  })
  assert.equal(missingFfmpeg.ok, false)
  if (!missingFfmpeg.ok) assert.equal(missingFfmpeg.diagnostic.code, 'DEPENDENCY_MISSING')
  assert.equal(existsSync(output), false)
  const timedOut = await buildSvrRun(join(projectDir, 'one-clip.svrun'), {
    ...renderOptions(projectDir, output),
    timeoutMs: 1,
  })
  assert.equal(timedOut.ok, false)
  if (!timedOut.ok) assert.equal(timedOut.diagnostic.code, 'RENDER_TIMEOUT')
  assert.equal(existsSync(output), false)
  assert.deepEqual(readdirSync(outDir), [])
  writeFileSync(output, 'previous-output')
  const failedAgain = await buildSvrRun(join(projectDir, 'one-clip.svrun'), {
    ...renderOptions(projectDir, output),
    chromiumPath: '/nonexistent/hypit-chromium',
  })
  assert.equal(failedAgain.ok, false)
  assert.equal(readFileSync(output, 'utf8'), 'previous-output')
  assert.deepEqual(readdirSync(outDir), ['failed.mp4'])
})
