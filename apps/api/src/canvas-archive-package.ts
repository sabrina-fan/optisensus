import { CanvasError, parseCanvasPackage } from './canvas/index.ts'
import type { ImportedCanvasProject } from './canvas/index.ts'
import type {
  ImportFinding,
  ParsedArchiveFile,
  ParsedImportArchive,
  ParsedImportProject,
} from './imports/types.ts'

export type CanvasArchiveConversion =
  | { ok: true; projects: ImportedCanvasProject[] }
  | { ok: false; finding: ImportFinding }

function packageFile(file: ParsedArchiveFile): Record<string, unknown> {
  return {
    storageKey: file.storageKey,
    path: file.path,
    mimeType: file.mimeType,
    bytes: file.bytes,
    sha256: file.sha256,
  }
}

function packageProject(project: ParsedImportProject): Record<string, unknown> {
  return {
    project: project.snapshot,
    files: (project.archiveFiles ?? []).map(packageFile),
  }
}

function buildArchivePackage(parsed: ParsedImportArchive): Record<string, unknown> {
  return {
    app: 'infinite-canvas',
    version: 3,
    exportedAt: new Date().toISOString(),
    projects: parsed.projects.map(packageProject),
  }
}

function conversionFailure(error: unknown): ImportFinding {
  if (error instanceof CanvasError) {
    return { code: error.code, severity: 'error', message: error.message, location: 'projects.json' }
  }
  return {
    code: 'INVALID_CANVAS_PACKAGE',
    severity: 'error',
    message: '画布文档不合法',
    location: 'projects.json',
  }
}

export function parseCanvasArchiveProjects(parsed: ParsedImportArchive): CanvasArchiveConversion {
  try {
    const projects = parseCanvasPackage(buildArchivePackage(parsed))
    return { ok: true, projects }
  } catch (error) {
    return { ok: false, finding: conversionFailure(error) }
  }
}
