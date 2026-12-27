import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync, symlinkSync, unlinkSync } from 'node:fs'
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
  fixturePath,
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

test('IC-013 未构建的 1 秒短片不能以 5 秒工程导出，即使自报了真实摘要', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  const outputMp4 = join(tmp, 'short.mp4')
  const outputZip = join(tmp, 'result.zip')
  execFileSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-i',
      fixturePath('cuts.mp4'),
      '-ss',
      '1',
      '-t',
      '1',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      outputMp4,
    ],
    { timeout: 15000 },
  )
  const video = ffprobeStreams(outputMp4).find((stream) => stream.codec_type === 'video')
  assert.equal(video?.nb_frames, '30')
  writeFileSync(outputZip, 'old')
  const input = {
    projectDir,
    runFile: join(projectDir, 'one-clip.svrun'),
    outputMp4,
    outputZip,
    sha256: sha256(readFileSync(outputMp4)),
  }
  const result = await exportHypitPackage(input)
  assert.equal(result.ok, false)
  assert.equal(readFileSync(outputZip, 'utf8'), 'old')
})

test('IC-013 导出只消费本项目版本的成功构建，拒绝伪造证明、替换成片与工程漂移', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  const runFile = join(projectDir, 'one-clip.svrun')
  const outputMp4 = join(tmp, 'built.mp4')
  const outputZip = join(tmp, 'result.zip')
  const project = {
    workspaceId: 'workspace',
    ownerNamespace: 'namespace',
    projectId: 'project',
    projectVersion: 2,
  }
  const options = { ...renderOptions(projectDir, outputMp4), project }
  const built = await buildSvrRun(runFile, options)
  expectBuildSuccess(built)
  const input = { projectDir, runFile, outputMp4, outputZip, project, buildId: built.build.id }
  const exported = await exportHypitPackage(input)
  assert.ok(exported.ok)
  assert.deepEqual(exported.manifest.build, built.proof)
  assert.equal(built.proof.projectVersion, 2)
  assert.equal(built.proof.video.frameCount, 150)
  assert.equal(built.proof.video.durationSeconds, 5)
  assert.equal(built.proof.video.sha256, sha256(readFileSync(outputMp4)))
  assert.match(built.proof.programSha256, /^[a-f0-9]{64}$/u)
  assert.match(built.proof.projectSha256, /^[a-f0-9]{64}$/u)
  const previous = readFileSync(outputZip)
  const denied = async (change: Partial<typeof input>) => {
    const result = await exportHypitPackage({ ...input, ...change })
    assert.equal(result.ok, false)
    assert.deepEqual(readFileSync(outputZip), previous)
  }
  for (const patch of [
    { projectVersion: 1 },
    { workspaceId: 'other' },
    { ownerNamespace: 'other' },
    { projectId: 'other' },
  ])
    await denied({ project: { ...project, ...patch } })
  await denied({ buildId: 'unknown' })
  await denied({ runFile: join(projectDir, 'two-tracks.svrun') })
  await denied({ outputZip: join(projectDir, 'source.zip') })
  await denied({ outputZip: join(tmp, '..', `outside-${built.build.id}.zip`) })
  const { project: _, buildId: __, ...unscoped } = input
  assert.equal((await exportHypitPackage(unscoped)).ok, false)
  await replaceInputs(input, denied)
  const bytes = await replaceVideo(built, denied)
  assert.ok((await exportHypitPackage(input)).ok)
  const saved = readFileSync(outputZip)
  const failed = await buildSvrRun(join(projectDir, 'build.svrun'), options)
  assert.equal(failed.ok, false)
  assert.equal((await exportHypitPackage(input)).ok, false)
  assert.deepEqual(readFileSync(outputZip), saved)
  assert.deepEqual(readFileSync(outputMp4), bytes)
})

async function replaceVideo(
  built: Extract<BuildOutcome, { ok: true }>,
  denied: (change: Record<string, never>) => Promise<void>,
) {
  const outputMp4 = built.output.path
  const bytes = readFileSync(outputMp4)
  const substitute = Buffer.from(bytes)
  substitute[substitute.length - 1] = substitute.at(-1)! ^ 1
  writeFileSync(outputMp4, substitute)
  built.proof.video.sha256 = sha256(substitute)
  built.output.sha256 = sha256(substitute)
  await denied({})
  writeFileSync(outputMp4, bytes)
  return bytes
}

async function replaceInputs(
  input: { projectDir: string; outputMp4: string },
  denied: (change: { outputMp4?: string }) => Promise<void>,
) {
  const { projectDir, outputMp4 } = input
  const copy = join(projectDir, '..', 'copy.mp4')
  const bytes = readFileSync(outputMp4)
  writeFileSync(copy, bytes)
  await denied({ outputMp4: copy })
  unlinkSync(outputMp4)
  symlinkSync(copy, outputMp4)
  await denied({})
  unlinkSync(outputMp4)
  writeFileSync(outputMp4, bytes)
  for (const name of [
    'one-clip.svrun',
    'one-clip.svml',
    'recipes.svs',
    'rounded.png',
    'hypit.runtime.json',
  ]) {
    const path = join(projectDir, name)
    const original = readFileSync(path)
    writeFileSync(path, Buffer.concat([original, Buffer.from(' ')]))
    await denied({})
    writeFileSync(path, original)
  }
}

test('IC-013 构建拒绝链接输入及向工程源目录写成片，保留旧文件', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  const file = join(projectDir, 'one-clip.svrun')
  const out = join(tmp, 'old.mp4')
  writeFileSync(out, 'old')
  const image = join(projectDir, 'rounded.png')
  const external = join(tmp, 'outside.png')
  writeFileSync(external, readFileSync(image))
  unlinkSync(image)
  symlinkSync(external, image)
  const attempt = await buildSvrRun(file, renderOptions(projectDir, out))
  assert.ok(!attempt.ok)
  assert.equal(attempt.diagnostic.code, 'SOURCE_PATH')
  assert.equal(readFileSync(out, 'utf8'), 'old')
  unlinkSync(image)
  writeFileSync(image, readFileSync(external))
  const invalid = await buildSvrRun(file, renderOptions(projectDir, join(projectDir, 'bad.mp4')))
  assert.ok(!invalid.ok)
  assert.equal(invalid.diagnostic.code, 'SOURCE_PATH')
})
