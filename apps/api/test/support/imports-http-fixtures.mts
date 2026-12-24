import assert from 'node:assert/strict'
import type { TestSpace } from '@optisensus/database'
import {
  readbackAssetTablesInScope,
  readbackImportPreflightById,
  readbackImportPreflightsInScope,
  readbackProjectImportsInScope,
} from '../../../../infrastructure/database/support/imports-http-readback.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { icImageBytes, icManifest, sha256Hex } from './imports-archive-fixtures.mts'
import { buildZip } from './imports-zip-builder.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'

export type PreflightFinding = {
  code: string
  severity: string
  message: string
  location: string
}

export type PreflightMediaReport = {
  archiveMember: string
  fields: string[]
  name: string
  category: string
  purpose: string
  mimeType: string
  bytes: number
  sha256: string
  assetId: string
  versionLinkId: string
  platformVersionId: string
  referenceId: string
  reused: boolean
  platformDeduplicated: boolean
}

export type ImportReport = {
  source: { projectId: string; version: string; digest: string; name: string }
  project: { id: string; name: string; version: number }
  format: { kind: string; version: number | null }
  archive: { sha256: string; byteSize: number; fileName: string }
  media: PreflightMediaReport[]
  sourceFiles: { path: string; bytes: number; sha256: string }[]
  preflight: { id: string; includeAccountData: boolean; report: PreflightView }
}

export type ImportView = {
  id: string
  preflightId: string
  format: { kind: string; version: number }
  archive: { sha256: string; byteSize: number }
  source: { projectId: string; version: string; digest: string }
  project: { id: string; name: string; version: number }
  report: ImportReport
  createdAt: string
}

export type PreflightView = {
  id: string
  ready: boolean
  archive: { fileName: string; sha256: string; byteSize: number }
  format: { kind: string; version: number | null; workbench: string | null; manifest: string | null }
  findings: PreflightFinding[]
  missingMedia: { projectSourceId: string; field: string; expectedPath: string; reason: string }[]
  damagedMembers: { path: string; code: string; message: string }[]
  digestMismatches: { path: string; location: string; expected: string; actual: string }[]
  references: Record<string, unknown>[]
  localPaths: { location: string; value: string }[]
  unparseableFields: Record<string, unknown>[]
  accountData: { included: boolean; entries: Record<string, unknown>[] }
  projects: { sourceId: string; sourceVersion: string; sourceDigest: string; name: string }[]
  expectedWrites: {
    preflightRecords: number
    importRecords: number
    projects: number
    mediaFiles: number
    mediaBytes: number
    assetRecords: number
    assetVersions: number
    assetReferences: number
    uploads: number
    holds: number
    reusableAssetVersions: number
  }
}

export type ConfirmBody = {
  status: 'ok'
  idempotent: boolean
  preflightId: string
  imports: ImportView[]
}

export type DbRow = Record<string, unknown>

export function importsPath(group: SyntheticGroup): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/imports`
}

export function projectsPathOf(group: SyntheticGroup): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects`
}

export function projectAssetsPathOf(group: SyntheticGroup, projectId: string): string {
  return `${projectsPathOf(group)}/${projectId}/assets`
}

export function preflightRequest(
  ctx: PermissionContext,
  group: SyntheticGroup,
  archive: Buffer,
  options: {
    cookie?: string
    fileName?: string
    includeAccountData?: boolean
    archiveSha256?: string
  } = {},
): Promise<ApiResponse> {
  const body: Record<string, unknown> = {
    archiveBase64: archive.toString('base64'),
    fileName: options.fileName ?? '历史工程.zip',
    includeAccountData: options.includeAccountData ?? false,
  }
  if (options.archiveSha256 !== undefined) body.archiveSha256 = options.archiveSha256
  return ctx.client.request(`${importsPath(group)}/preflight`, {
    method: 'POST',
    cookie: options.cookie ?? group.account.cookie,
    body,
  })
}

export function confirmRequest(
  ctx: PermissionContext,
  group: SyntheticGroup,
  preflightId: string,
  archive: Buffer,
  options: { cookie?: string; archiveSha256?: string } = {},
): Promise<ApiResponse> {
  const body: Record<string, unknown> = {
    preflightId,
    archiveBase64: archive.toString('base64'),
  }
  if (options.archiveSha256 !== undefined) body.archiveSha256 = options.archiveSha256
  return ctx.client.request(`${importsPath(group)}/confirm`, {
    method: 'POST',
    cookie: options.cookie ?? group.account.cookie,
    body,
  })
}

export function getImportRequest(
  ctx: PermissionContext,
  group: SyntheticGroup,
  importId: string,
  cookie = group.account.cookie,
): Promise<ApiResponse> {
  return ctx.client.request(`${importsPath(group)}/${encodeURIComponent(importId)}`, { cookie })
}

export function preflightOkOf(response: ApiResponse): PreflightView {
  assert.equal(response.status, 201, response.text)
  const body = response.body as { status?: string; preflight?: PreflightView }
  assert.equal(body.status, 'ok')
  assert.ok(body.preflight, '响应应包含 preflight')
  assert.equal(body.preflight.ready, true)
  assert.match(body.preflight.id, /^ipf_/u)
  return body.preflight
}

export function rejectedReportOf(response: ApiResponse): PreflightView {
  assert.equal(response.status, 422, response.text)
  const body = response.body as { code?: string; message?: string; report?: PreflightView }
  assert.equal(body.code, 'IMPORT_ARCHIVE_REJECTED')
  assert.equal(typeof body.message, 'string')
  assert.ok(body.report, '拒绝响应应包含预检报告')
  assert.equal(body.report.ready, false)
  return body.report
}

export function errorCodesOf(report: PreflightView): string[] {
  return report.findings.filter((finding) => finding.severity === 'error').map((finding) => finding.code)
}

export function confirmOkOf(response: ApiResponse, idempotent: boolean): ConfirmBody {
  assert.equal(response.status, idempotent ? 200 : 201, response.text)
  const body = response.body as ConfirmBody
  assert.equal(body.status, 'ok')
  assert.equal(body.idempotent, idempotent)
  assert.match(body.preflightId, /^ipf_/u)
  assert.ok(Array.isArray(body.imports) && body.imports.length > 0, '确认响应应包含导入记录')
  for (const item of body.imports) {
    assert.match(item.id, /^imp_/u)
    assert.match(item.project.id, /^prj_/u)
    assert.equal(item.project.version, 1)
    assert.equal(item.report.project.id, item.project.id)
    assert.equal(item.report.format.kind, item.format.kind)
    assert.equal(item.report.archive.sha256, item.archive.sha256)
    assert.ok(item.report.media.length > 0, '导入报告应列出媒体')
  }
  return body
}

export function assertImportResponseSafe(response: ApiResponse, forbidden: readonly string[] = []): void {
  for (const field of ['ownerNamespace', 'workspaceId', 'createdByUserId']) {
    assert.ok(!response.text.includes(field), `导入响应不得包含内部字段 ${field}`)
  }
  assert.ok(!response.text.includes('"snapshot"'), '导入响应不得直接暴露内部快照字段')
  for (const value of forbidden) {
    assert.ok(!response.text.includes(value), `导入响应不得泄露 ${value}`)
  }
}

export function mediaWhere(
  item: ImportView,
  predicate: (media: PreflightMediaReport) => boolean,
): PreflightMediaReport {
  const found = item.report.media.filter(predicate)
  assert.equal(found.length, 1, '应定位到唯一媒体引用')
  return found[0]!
}

export function mediaByMember(item: ImportView, member: string): PreflightMediaReport {
  return mediaWhere(item, (media) => media.archiveMember === member)
}

export function assertMediaHeld(platform: AssetsPlatformStub, media: PreflightMediaReport): void {
  const holds = platform.activeHolds(media.platformVersionId)
  assert.ok(holds.includes(`asset:${media.assetId}`), `缺少素材库持有: ${holds.join(',')}`)
  assert.ok(holds.includes(`ref:${media.referenceId}`), `缺少项目引用持有: ${holds.join(',')}`)
}

export function uploadCreateCount(platform: AssetsPlatformStub): number {
  return platform.requests.filter(
    (entry) => entry.method === 'POST' && entry.pathname === '/v1/storage/uploads',
  ).length
}

export async function projectListOf(
  ctx: PermissionContext,
  group: SyntheticGroup,
  cookie = group.account.cookie,
): Promise<{ id: string; name: string; version: number }[]> {
  const response = await ctx.client.request(projectsPathOf(group), { cookie })
  assert.equal(response.status, 200, response.text)
  const body = response.body as {
    status?: string
    projects?: { id: string; name: string; version: number }[]
  }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.projects))
  return body.projects
}

export type ImportedAssetView = {
  id: string
  projectId: string
  versionCount: number
  currentVersion: { versionId: string; sha256: string; byteSize: number; contentType: string } | null
}

export async function projectAssetsOf(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  cookie = group.account.cookie,
): Promise<ImportedAssetView[]> {
  const response = await ctx.client.request(projectAssetsPathOf(group, projectId), { cookie })
  assert.equal(response.status, 200, response.text)
  const body = response.body as { status?: string; assets?: ImportedAssetView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.assets))
  return body.assets
}

export async function readImportedMediaBytes(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  media: PreflightMediaReport,
  cookie = group.account.cookie,
): Promise<Buffer> {
  const path = `${projectAssetsPathOf(group, projectId)}/${media.assetId}/versions/${media.platformVersionId}/read-grants`
  const response = await ctx.client.request(path, {
    method: 'POST',
    cookie,
    body: { purpose: 'preview' },
  })
  assert.equal(response.status, 201, response.text)
  const grant = (response.body as { grant?: { url?: string; method?: string } }).grant
  assert.ok(grant?.url)
  assert.equal(grant.method, 'GET')
  const fetched = await fetch(grant.url)
  assert.equal(fetched.status, 200)
  const bytes = Buffer.from(await fetched.arrayBuffer())
  assert.equal(bytes.length, media.bytes)
  assert.equal(sha256Hex(bytes), media.sha256)
  return bytes
}

export async function readMediaGrantResponse(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  media: PreflightMediaReport,
  cookie?: string,
): Promise<ApiResponse> {
  return ctx.client.request(
    `${projectAssetsPathOf(group, projectId)}/${media.assetId}/versions/${media.platformVersionId}/read-grants`,
    {
      method: 'POST',
      cookie: cookie ?? group.account.cookie,
      body: { purpose: 'preview' },
    },
  )
}

export function preflightRowById(space: TestSpace, preflightId: string): Promise<DbRow | null> {
  const url = space.runtimeEnv.OPTISENSUS_IMPORTS_DATABASE_URL
  assert.ok(url, '测试空间应提供历史工程导入数据库连接')
  return readbackImportPreflightById(url, preflightId)
}

export function preflightRowsInScope(space: TestSpace, group: SyntheticGroup): Promise<DbRow[]> {
  const url = space.runtimeEnv.OPTISENSUS_IMPORTS_DATABASE_URL
  assert.ok(url, '测试空间应提供历史工程导入数据库连接')
  return readbackImportPreflightsInScope(url, {
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
    workbench: group.workbench,
  })
}

export function importRowsInScope(space: TestSpace, group: SyntheticGroup): Promise<DbRow[]> {
  const url = space.runtimeEnv.OPTISENSUS_IMPORTS_DATABASE_URL
  assert.ok(url, '测试空间应提供历史工程导入数据库连接')
  return readbackProjectImportsInScope(url, {
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
    workbench: group.workbench,
  })
}

export function assetTablesInScope(
  space: TestSpace,
  group: SyntheticGroup,
): Promise<{ assets: DbRow[]; links: DbRow[]; references: DbRow[] }> {
  const url = space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL
  assert.ok(url, '测试空间应提供素材数据库连接')
  return readbackAssetTablesInScope(url, {
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
  })
}

export function icSingleImageArchive(
  options: {
    projectId?: string
    title?: string
    updatedAt?: string
    imageBytes?: Buffer
    imageMime?: string
    imagePath?: string
  } = {},
): Buffer {
  const image = options.imageBytes ?? icImageBytes()
  const projectId = options.projectId ?? 'ic-project-1'
  const imagePath = options.imagePath ?? `projects/${projectId}/files/image.png`
  const manifest = icManifest()
  const projects = manifest.projects as Record<string, unknown>[]
  const entry = projects[0]!
  const project = entry.project as Record<string, unknown>
  project.id = projectId
  project.title = options.title ?? '历史画布工程'
  project.updatedAt = options.updatedAt ?? '2026-12-23T04:55:05.536Z'
  project.nodes = (project.nodes as Record<string, unknown>[]).filter((node) => node.type === 'image')
  project.connections = []
  entry.files = [
    {
      storageKey: 'image:one',
      path: imagePath,
      mimeType: options.imageMime ?? 'image/png',
      bytes: image.length,
      sha256: sha256Hex(image),
    },
  ]
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(manifest) },
    { name: imagePath, data: image },
  ])
}
