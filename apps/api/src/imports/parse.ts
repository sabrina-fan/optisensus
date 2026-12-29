import { addError, createImportContext, hasErrors, type ImportContext } from './context.ts'
import { detectJmManifest, parseJmTaskArchive } from './parse-jm.ts'
import { parseCyBookArchive, redactCyLocalPaths } from './parse-cy.ts'
import { parseInfiniteCanvasArchive } from './parse-ic.ts'
import { scanTextMembers } from './security.ts'
import type {
  ArchiveFormat,
  ExpectedWrites,
  ImportParseOptions,
  ParsedImportArchive,
  ParsedImportProject,
  PreflightReport,
} from './types.ts'
import { readZipArchive } from './zip.ts'
import { sha256Hex } from './util.ts'

type Detection = {
  format: ArchiveFormat
  kind: 'ic' | 'cy' | 'jm' | 'jm-ambiguous' | 'unsupported'
}

function detectArchive(members: Map<string, Buffer>): Detection {
  if (members.has('projects.json')) {
    return {
      format: { kind: 'infinite-canvas', version: null, workbench: 'ic', manifest: 'projects.json' },
      kind: 'ic',
    }
  }
  if (members.has('project/data.json')) {
    return {
      format: { kind: 'cy-book', version: null, workbench: 'cy', manifest: 'project/data.json' },
      kind: 'cy',
    }
  }
  const jm = detectJmManifest(members)
  if (jm.manifest !== null) {
    return { format: { kind: 'jm-task', version: null, workbench: 'jm', manifest: jm.manifest }, kind: 'jm' }
  }
  if (jm.ambiguous) {
    return {
      format: { kind: 'jm-task', version: null, workbench: 'jm', manifest: null },
      kind: 'jm-ambiguous',
    }
  }
  if (members.has('assets.json')) {
    return {
      format: { kind: 'unsupported', version: null, workbench: null, manifest: 'assets.json' },
      kind: 'unsupported',
    }
  }
  return {
    format: { kind: 'unsupported', version: null, workbench: null, manifest: null },
    kind: 'unsupported',
  }
}

function runParser(
  ctx: ImportContext,
  options: ImportParseOptions,
  detection: Detection,
): ParsedImportProject[] {
  if (detection.kind === 'unsupported') {
    if (detection.format.manifest === 'assets.json') {
      addError(ctx, 'UNSUPPORTED_FORMAT', '该归档是素材包，不是可导入的历史工程', 'assets.json#app')
    } else {
      addError(ctx, 'UNSUPPORTED_FORMAT', '不受支持的历史工程归档格式', 'archive')
    }
    return []
  }
  if (detection.kind === 'jm-ambiguous') {
    addError(ctx, 'MANIFEST_AMBIGUOUS', '归档中包含多个任务工程清单', 'archive')
    return []
  }
  const manifest = detection.format.manifest ?? 'archive'
  if (detection.format.workbench !== null && detection.format.workbench !== options.workbench) {
    addError(
      ctx,
      'FORMAT_WORKBENCH_MISMATCH',
      `归档属于 ${detection.format.workbench} 工作台，不能导入到 ${options.workbench} 工作台`,
      manifest,
    )
    return []
  }
  const parsed =
    detection.kind === 'ic'
      ? parseInfiniteCanvasArchive(ctx)
      : detection.kind === 'cy'
        ? parseCyBookArchive(ctx)
        : parseJmTaskArchive(ctx, manifest)
  detection.format.version = parsed.version
  const excluded = new Set<string>([manifest])
  scanTextMembers(ctx, ctx.members, excluded)
  if (detection.kind === 'cy') redactCyLocalPaths(ctx)
  return parsed.projects
}

function summarizeProjects(projects: ParsedImportProject[]): PreflightReport['projects'] {
  return projects.map((project) => ({
    sourceId: project.sourceId,
    sourceVersion: project.sourceVersion,
    sourceDigest: project.sourceDigest,
    name: project.name,
    mediaCount: project.media.length,
    referenceCount: project.references.length,
  }))
}

function computeExpectedWrites(projects: ParsedImportProject[]): ExpectedWrites {
  const uniqueAssets = new Map<string, number>()
  let referenceCount = 0
  for (const project of projects) {
    const projectKeys = new Set<string>()
    for (const media of project.media) {
      const key = `${media.sha256}:${media.mimeType}`
      uniqueAssets.set(key, media.bytes)
      projectKeys.add(key)
    }
    referenceCount += projectKeys.size
  }
  let mediaBytes = 0
  for (const bytes of uniqueAssets.values()) mediaBytes += bytes
  return {
    preflightRecords: 1,
    importRecords: projects.length,
    projects: projects.length,
    mediaFiles: uniqueAssets.size,
    mediaBytes,
    assetRecords: uniqueAssets.size,
    assetVersions: uniqueAssets.size,
    assetReferences: referenceCount,
    uploads: uniqueAssets.size,
    holds: uniqueAssets.size + referenceCount,
    reusableAssetVersions: 0,
  }
}

function duplicateSourceCheck(ctx: ImportContext, projects: ParsedImportProject[]): void {
  const seen = new Set<string>()
  projects.forEach((project, index) => {
    const key = `${project.sourceId}\u0000${project.sourceVersion}`
    if (seen.has(key)) {
      addError(ctx, 'DUPLICATE_SOURCE_PROJECT', '归档包含重复的来源项目版本', `projects[${index}]`)
    }
    seen.add(key)
  })
}

export function parseImportArchive(archive: Buffer, options: ImportParseOptions): ParsedImportArchive {
  const ctx = createImportContext(new Map(), options.includeAccountData === true)
  const archiveSha256 = sha256Hex(archive)
  if (options.archiveSha256 !== undefined && options.archiveSha256.toLowerCase() !== archiveSha256) {
    addError(ctx, 'ARCHIVE_DIGEST_MISMATCH', '归档文件摘要与声明不一致', 'archive')
  }
  readZipArchive(archive, ctx)
  const detection = detectArchive(ctx.members)
  const projects = runParser(ctx, options, detection)
  duplicateSourceCheck(ctx, projects)
  const archiveInfo = {
    fileName: options.fileName ?? 'archive.zip',
    sha256: archiveSha256,
    byteSize: archive.length,
  }
  const expectedWrites = computeExpectedWrites(projects)
  const manifestPath = detection.format.manifest
  const manifestBytes = manifestPath === null ? undefined : ctx.members.get(manifestPath)
  const manifestHash = manifestBytes === undefined ? archiveSha256 : sha256Hex(manifestBytes)
  const ready =
    !hasErrors(ctx) &&
    projects.length > 0 &&
    detection.format.kind !== 'unsupported' &&
    detection.format.version !== null
  const report: PreflightReport = {
    ready,
    archive: archiveInfo,
    format: detection.format,
    findings: ctx.findings,
    missingMedia: ctx.missingMedia,
    damagedMembers: ctx.damagedMembers,
    digestMismatches: ctx.digestMismatches,
    references: projects.flatMap((project) => project.references),
    localPaths: ctx.localPaths,
    unparseableFields: ctx.unparseableFields,
    accountData: { included: ctx.includeAccountData, entries: ctx.accountEntries },
    projects: summarizeProjects(projects),
    expectedWrites,
  }
  return {
    format: detection.format,
    archiveSha256,
    archiveByteSize: archive.length,
    manifestHash,
    projects,
    report,
  }
}
