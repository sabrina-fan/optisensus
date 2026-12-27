import { requireBuild, type BuildProof, type BuildProject } from './build.ts'
import { destination, digest, readRegular, verifiedEntries } from './build-files.ts'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { buildCanvasArchiveZip, type CanvasArchiveZipEntry } from '../canvas-archive-zip.ts'
import { diagnosticOf, fail, type HypitResult } from './errors.ts'
import { withStagedOutput } from './staging.ts'

export type ExportOptions = {
  projectDir?: string | undefined
  project?: BuildProject
  buildId?: string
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
  build: BuildProof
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

function buildManifest(
  proof: BuildProof,
  entries: readonly CanvasArchiveZipEntry[],
  videoData: Buffer,
  exportedAt: string,
): ExportManifest {
  const project = entries
    .filter((entry) => entry.name.startsWith('project/'))
    .map((entry) => ({ path: entry.name, sha256: digest(entry.data), bytes: entry.data.length }))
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
    targets: proof.targets,
    build: proof,
    video: { path: 'output/final.mp4', sha256: digest(videoData), bytes: videoData.length },
    project,
  }
}

async function exportUnsafe(options: ExportOptions): Promise<ExportResult> {
  const videoPath = resolve(options.outputMp4)
  const { inputs, proof } = requireBuild(videoPath, options.project, options.buildId)
  if (
    resolve(options.runFile) !== inputs.runPath ||
    resolve(options.projectDir ?? inputs.projectDir) !== inputs.projectDir
  )
    fail('SOURCE_UNAUTHORIZED', '工程与构建不一致')
  const zipPath = destination(inputs.projectDir, options.outputZip, '.zip')
  destination(inputs.projectDir, videoPath, '.mp4')
  const projectEntries = verifiedEntries(inputs, proof.projectSha256)
  const videoData = readRegular(videoPath, proof.video.bytes)
  if (videoData.length !== proof.video.bytes || digest(videoData) !== proof.video.sha256)
    fail('MEDIA_INVALID', '成片与构建结果不一致')
  const manifest = buildManifest(proof, projectEntries, videoData, new Date().toISOString())
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  const entries: CanvasArchiveZipEntry[] = [
    { name: 'manifest.json', data: manifestBytes },
    ...projectEntries,
    { name: 'output/final.mp4', data: videoData },
  ]
  const archive = buildCanvasArchiveZip(entries)
  await withStagedOutput(zipPath, 'export.zip', async (stagePath) => {
    await writeFile(stagePath, archive)
    destination(inputs.projectDir, zipPath, '.zip')
    requireBuild(videoPath, options.project, proof.buildId)
  })
  return {
    path: options.outputZip,
    sha256: digest(archive),
    bytes: archive.length,
    entries: entries.map((entry) => entry.name),
    manifest,
  }
}

export async function exportHypitPackage(options: ExportOptions): Promise<HypitResult<ExportResult>> {
  try {
    return { ok: true, ...(await exportUnsafe(structuredClone(options))) }
  } catch (error) {
    return { ok: false, diagnostic: diagnosticOf(error) }
  }
}
