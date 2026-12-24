import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { buildCanvasArchiveZip, type CanvasArchiveZipEntry } from '../canvas-archive-zip.ts'
import { diagnosticOf, fail, type HypitResult } from './errors.ts'
import { loadSvrun } from './svrun.ts'
import { withStagedOutput } from './staging.ts'
import type { RenderProgram } from './svml-model.ts'

export type ExportOptions = {
  projectDir?: string | undefined
  runFile: string
  outputMp4: string
  outputZip: string
}

type ExportManifest = {
  format: 'hypit.export@1'
  app: 'infinite-canvas'
  exportedAt: string
  tool: {
    compatibility: '@hypit/hypit 0.3.8 CLI surface'
    implementation: 'clean-room compatible runtime'
    licenseNotice: string
    internalUseOnly: true
  }
  targets: string[]
  video: { path: string; sha256: string; bytes: number }
  project: { path: string; sha256: string; bytes: number }[]
}

export type ExportResult = {
  path: string
  sha256: string
  bytes: number
  entries: string[]
  manifest: ExportManifest
}

const LICENSE_NOTICE =
  'Hypit 名称与版权归 Hypit.AI 所有；本包为洁净室兼容实现，不含 Hypit 源代码。' +
  '仅限单组织内部验证使用；对外托管、多租户或转售须另行取得书面授权。'

function sha256Hex(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function normalizeRelative(projectDir: string, candidate: string): string | undefined {
  const rel = relative(projectDir, resolve(projectDir, candidate)).replaceAll('\\', '/')
  if (rel.length === 0 || rel.startsWith('..') || rel.split('/').includes('..')) return undefined
  return rel
}

function projectFileEntries(
  program: RenderProgram,
  runRelative: string,
  projectDir: string,
): CanvasArchiveZipEntry[] {
  const relFiles = new Set<string>()
  const candidates = [runRelative, program.sourceFile, program.recipeSource]
  for (const track of program.tracks) {
    for (const clip of track.clips) candidates.push(clip.imagePath)
  }
  for (const candidate of candidates) {
    const rel = normalizeRelative(projectDir, candidate)
    if (rel === undefined) fail('SVML_INVALID', `导出项目文件路径不合法：${candidate}`)
    relFiles.add(rel)
  }
  if (existsSync(resolve(projectDir, 'hypit.runtime.json'))) relFiles.add('hypit.runtime.json')
  const entries: CanvasArchiveZipEntry[] = []
  for (const rel of [...relFiles].sort()) {
    const filePath = resolve(projectDir, rel)
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      fail('SVML_ASSET_MISSING', `导出缺少项目文件：${rel}`)
    }
    const data = readFileSync(filePath)
    entries.push({ name: `project/${rel.replaceAll('\\', '/')}`, data })
  }
  return entries
}

function buildManifest(
  program: RenderProgram,
  entries: readonly CanvasArchiveZipEntry[],
  videoData: Buffer,
  exportedAt: string,
): ExportManifest {
  const project = entries
    .filter((entry) => entry.name.startsWith('project/'))
    .map((entry) => ({ path: entry.name, sha256: sha256Hex(entry.data), bytes: entry.data.length }))
  return {
    format: 'hypit.export@1',
    app: 'infinite-canvas',
    exportedAt,
    tool: {
      compatibility: '@hypit/hypit 0.3.8 CLI surface',
      implementation: 'clean-room compatible runtime',
      licenseNotice: LICENSE_NOTICE,
      internalUseOnly: true,
    },
    targets: [`${program.video.id}.video`],
    video: { path: 'output/final.mp4', sha256: sha256Hex(videoData), bytes: videoData.length },
    project,
  }
}

async function exportUnsafe(options: ExportOptions): Promise<ExportResult> {
  const videoPath = resolve(options.outputMp4)
  if (!existsSync(videoPath) || !statSync(videoPath).isFile()) {
    fail('SVML_ASSET_MISSING', `导出缺少成片：${options.outputMp4}`)
  }
  const info = loadSvrun(options.runFile, { projectDir: options.projectDir })
  const runRelative = relative(info.projectDir, info.runPath).replaceAll('\\', '/')
  if (runRelative.startsWith('..')) fail('SVML_INVALID', 'SVRun 必须位于项目目录内')
  const projectEntries = projectFileEntries(info.program, runRelative, info.projectDir)
  const videoData = readFileSync(videoPath)
  if (videoData.length === 0) fail('MEDIA_INVALID', '成片为空')
  const manifest = buildManifest(info.program, projectEntries, videoData, new Date().toISOString())
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  const entries: CanvasArchiveZipEntry[] = [
    { name: 'manifest.json', data: manifestBytes },
    ...projectEntries,
    { name: 'output/final.mp4', data: videoData },
  ]
  const archive = buildCanvasArchiveZip(entries)
  await withStagedOutput(options.outputZip, 'export.zip', async (stagePath) => {
    await writeFile(stagePath, archive)
  })
  return {
    path: options.outputZip,
    sha256: sha256Hex(archive),
    bytes: archive.length,
    entries: entries.map((entry) => entry.name),
    manifest,
  }
}

export async function exportHypitPackage(options: ExportOptions): Promise<HypitResult<ExportResult>> {
  try {
    return { ok: true, ...(await exportUnsafe(options)) }
  } catch (error) {
    return { ok: false, diagnostic: diagnosticOf(error) }
  }
}
