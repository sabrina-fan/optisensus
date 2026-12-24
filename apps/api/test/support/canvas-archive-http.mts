import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { CanvasProjectView } from './canvas-http-client.mts'
import { canvasPath } from './canvas-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export type ArchiveFinding = {
  code: string
  severity: string
  message: string
  location: string
}

export type ArchiveMissingMedia = {
  projectSourceId: string
  field: string
  expectedPath: string
  reason: string
  storageKey?: string
}

export type ArchiveReport = {
  ready: boolean
  archive: { fileName: string; sha256: string; byteSize: number }
  format: { kind: string; version: number | null; workbench: string | null; manifest: string | null }
  findings: ArchiveFinding[]
  missingMedia: ArchiveMissingMedia[]
  damagedMembers: { path: string; code: string; message: string }[]
  digestMismatches: { path: string; location: string; expected: string; actual: string }[]
  projects: {
    sourceId: string
    sourceVersion: string
    sourceDigest: string
    name: string
    mediaCount: number
    referenceCount: number
  }[]
}

export function archiveImportPath(group: Pick<SyntheticGroup, 'workspaceId'>): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/ic/canvases/archive/import`
}

export function archiveExportPath(group: Pick<SyntheticGroup, 'workspaceId'>, canvasId: string): string {
  return `${canvasPath({ ...group, workbench: 'ic' }, canvasId)}/archive`
}

export function archiveImportBody(
  archive: Buffer,
  options: { fileName?: string; archiveSha256?: string } = {},
): Record<string, unknown> {
  return {
    archiveBase64: archive.toString('base64'),
    fileName: options.fileName ?? 'canvas-archive.zip',
    ...(options.archiveSha256 === undefined ? {} : { archiveSha256: options.archiveSha256 }),
  }
}

export async function requestArchiveImport(
  ctx: PermissionContext,
  group: SyntheticGroup,
  archive: Buffer,
  options: { fileName?: string; archiveSha256?: string } = {},
): Promise<ApiResponse> {
  return ctx.client.request(archiveImportPath(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body: archiveImportBody(archive, options),
  })
}

function parseCanvas(value: unknown): CanvasProjectView {
  assert.equal(typeof value, 'object')
  assert.ok(value !== null && !Array.isArray(value))
  const record = value as Record<string, unknown>
  assert.equal(typeof record.id, 'string')
  assert.ok(String(record.id).startsWith('prj_'))
  assert.equal(typeof record.name, 'string')
  assert.equal(typeof record.version, 'number')
  assert.equal(record.status, 'active')
  assert.equal(typeof record.document, 'object')
  assert.ok(record.document !== null && !Array.isArray(record.document))
  return record as unknown as CanvasProjectView
}

export function archiveReportOf(value: unknown): ArchiveReport {
  assert.equal(typeof value, 'object')
  assert.ok(value !== null && !Array.isArray(value))
  return value as ArchiveReport
}

export function parseArchiveImportSuccess(response: ApiResponse): {
  canvases: CanvasProjectView[]
  report: ArchiveReport
} {
  assert.equal(response.status, 201, response.text)
  const body = response.body as Record<string, unknown>
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.canvases))
  const report = archiveReportOf(body.report)
  assert.equal(report.ready, true)
  return {
    canvases: body.canvases.map(parseCanvas),
    report,
  }
}

export function parseArchiveImportRejected(
  response: ApiResponse,
  status = 422,
): { code: string; message: string; report: ArchiveReport } {
  assert.equal(response.status, status, response.text)
  const body = response.body as Record<string, unknown>
  assert.equal(body.code, 'CANVAS_ARCHIVE_REJECTED')
  assert.equal(typeof body.message, 'string')
  const report = archiveReportOf(body.report)
  assert.equal(report.ready, false)
  return { code: String(body.code), message: String(body.message), report }
}

export async function importArchive(
  ctx: PermissionContext,
  group: SyntheticGroup,
  archive: Buffer,
  options: { fileName?: string; archiveSha256?: string } = {},
): Promise<{ canvases: CanvasProjectView[]; report: ArchiveReport }> {
  const response = await requestArchiveImport(ctx, group, archive, options)
  return parseArchiveImportSuccess(response)
}

export async function exportArchive(
  ctx: PermissionContext,
  group: SyntheticGroup,
  canvasId: string,
): Promise<ApiResponse> {
  return ctx.client.request(archiveExportPath(group, canvasId), {
    cookie: group.account.cookie,
    headers: { Accept: 'application/zip' },
  })
}
