import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { assertNoAssetLeak, syntheticPng } from './assets-http-flow.mts'
import { canonicalJson } from '../../src/delivery/manifest.ts'
import type { DeliveryWorkbench } from '../../src/delivery/types.ts'

export type DeliveryItemView = {
  id: string
  itemKey: string
  kind: string
  kindLabel: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  status: 'pending' | 'uploaded' | 'failed'
  versionId: string | null
  attempts: number
  lastErrorCode: string | null
  createdAt: string
  updatedAt: string
}

export type DeliveryManifestView = {
  schema: string
  archiveId: string
  workbench: DeliveryWorkbench
  projectId: string
  archiveDate: string
  generatedAt: string
  totalByteSize: number
  items: {
    itemKey: string
    kind: string
    fileName: string
    contentType: string
    byteSize: number
    sha256: string
    versionId: string
  }[]
}

export type DeliveryArchiveView = {
  id: string
  projectId: string
  workbench: DeliveryWorkbench
  archiveDate: string
  archiveKey: string | null
  status: 'archiving' | 'partial_failure' | 'complete'
  manifestSha256: string | null
  generatedAt: string | null
  itemCount: number
  uploadedCount: number
  createdAt: string
  updatedAt: string
  manifest: DeliveryManifestView | null
  items: DeliveryItemView[]
}

export type DeliveryGrantView = {
  grantId: string
  archiveId: string
  itemId: string
  versionId: string
  url: string
  method: string
  purpose: string
  expiresAt: string
  renewedFromGrantId: string | null
}

export type DeliveryItemSpec = {
  itemKey: string
  kind: string
  fileName: string
  contentType: string
  bytes: Buffer
}

export function sha256Hex(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function deliveryPath(group: SyntheticGroup, projectId: string): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/deliveries`
}

export function deliveryItemSpec(
  itemKey: string,
  kind: string,
  seed: number,
  contentType = 'image/png',
  fileName?: string,
): DeliveryItemSpec {
  const bytes =
    contentType === 'image/png'
      ? syntheticPng(seed, 20 + (seed % 5))
      : Buffer.from(`synthetic-delivery-${seed}-${'x'.repeat(12 + (seed % 9))}`, 'utf8')
  const extension = contentType === 'image/png' ? 'png' : contentType === 'text/plain' ? 'txt' : 'bin'
  return {
    itemKey,
    kind,
    fileName: fileName ?? `${itemKey}.${extension}`,
    contentType,
    bytes,
  }
}

export function itemBody(spec: DeliveryItemSpec) {
  return {
    itemKey: spec.itemKey,
    kind: spec.kind,
    fileName: spec.fileName,
    contentType: spec.contentType,
    byteSize: spec.bytes.length,
    sha256: sha256Hex(spec.bytes),
    contentBase64: spec.bytes.toString('base64'),
  }
}

export function archiveBody(
  specs: readonly DeliveryItemSpec[],
  input: { archiveDate?: string; archiveKey?: string } = {},
) {
  return {
    ...(input.archiveDate === undefined ? {} : { archiveDate: input.archiveDate }),
    ...(input.archiveKey === undefined ? {} : { archiveKey: input.archiveKey }),
    items: specs.map(itemBody),
  }
}

export async function requestCreateArchive(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  body: unknown,
): Promise<ApiResponse> {
  return ctx.client.request(deliveryPath(group, project.id), {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
}

export function archiveViewOf(response: ApiResponse, expectedStatus: number): DeliveryArchiveView {
  assert.equal(response.status, expectedStatus, `交付响应异常: ${response.text}`)
  const body = response.body as { status?: string; archive?: DeliveryArchiveView; reused?: boolean }
  assert.equal(body.status, 'ok')
  assert.ok(body.archive, '响应应包含 archive')
  return body.archive
}

export function assertDeliverySafe(
  response: ApiResponse,
  group: SyntheticGroup,
  extra: readonly string[] = [],
): void {
  assertNoAssetLeak(response, [group.namespace, group.workspaceId, group.account.userId, ...extra])
  assert.ok(!response.text.includes('contentBase64'), '响应不得回显交付内容')
  assert.ok(!response.text.includes('localPath'), '响应不得包含本机路径')
}

export async function createArchive(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  specs: readonly DeliveryItemSpec[],
  input: { archiveDate?: string; archiveKey?: string; expectedStatus?: number } = {},
): Promise<DeliveryArchiveView> {
  const response = await requestCreateArchive(ctx, group, project, archiveBody(specs, input))
  assertDeliverySafe(response, group)
  return archiveViewOf(response, input.expectedStatus ?? 201)
}

export async function listArchives(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  query = '',
): Promise<ApiResponse> {
  return ctx.client.request(`${deliveryPath(group, project.id)}${query}`, {
    cookie: group.account.cookie,
  })
}

export async function getArchive(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  archiveId: string,
): Promise<ApiResponse> {
  return ctx.client.request(`${deliveryPath(group, project.id)}/${archiveId}`, {
    cookie: group.account.cookie,
  })
}

export async function issueDownloadGrant(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  archiveId: string,
  itemId: string,
): Promise<{ response: ApiResponse; grant: DeliveryGrantView }> {
  const response = await ctx.client.request(
    `${deliveryPath(group, project.id)}/${archiveId}/items/${itemId}/download-grants`,
    { method: 'POST', cookie: group.account.cookie, body: {} },
  )
  assert.equal(response.status, 201, `下载授权响应异常: ${response.text}`)
  const body = response.body as { status?: string; grant?: DeliveryGrantView }
  assert.equal(body.status, 'ok')
  assert.ok(body.grant, '响应应包含 grant')
  return { response, grant: body.grant }
}

export async function fetchGrant(
  grant: DeliveryGrantView,
): Promise<{ status: number; bytes: Buffer; text: string }> {
  const response = await fetch(grant.url, { method: 'GET' })
  const bytes = Buffer.from(await response.arrayBuffer())
  const text = bytes.toString('utf8')
  return { status: response.status, bytes, text }
}

export function assertManifestConsistent(archive: DeliveryArchiveView): void {
  const manifest = archive.manifest
  const manifestSha256 = archive.manifestSha256
  assert.ok(manifest, '完整归档应包含清单')
  assert.ok(manifestSha256, '完整归档应包含清单摘要')
  assert.equal(manifest.schema, 'optisensus.delivery-manifest.v1')
  assert.equal(manifest.archiveId, archive.id)
  assert.equal(manifest.workbench, archive.workbench)
  assert.equal(manifest.projectId, archive.projectId)
  assert.equal(manifest.archiveDate, archive.archiveDate)
  assert.equal(manifest.generatedAt, archive.generatedAt)
  assert.equal(manifest.items.length, archive.items.length)
  assert.equal(
    manifest.totalByteSize,
    archive.items.reduce((total, item) => total + item.byteSize, 0),
  )
  assert.equal(sha256Hex(canonicalJson(manifest)), manifestSha256)
  for (const [index, item] of archive.items.entries()) {
    const manifestItem: DeliveryManifestView['items'][number] = manifest.items[index]!
    assert.equal(manifestItem.itemKey, item.itemKey)
    assert.equal(manifestItem.kind, item.kind)
    assert.equal(manifestItem.fileName, item.fileName)
    assert.equal(manifestItem.byteSize, item.byteSize)
    assert.equal(manifestItem.sha256, item.sha256)
    assert.equal(manifestItem.versionId, item.versionId)
  }
}

export function platformCounts(platform: AssetsPlatformStub) {
  const matching = (method: string, pattern: RegExp) =>
    platform.requests.filter((entry) => entry.method === method && pattern.test(entry.pathname)).length
  return {
    uploadCreates: matching('POST', /^\/v1\/storage\/uploads$/u),
    completes: matching('POST', /^\/v1\/storage\/uploads\/[^/]+\/complete$/u),
    holds: matching('POST', /^\/v1\/storage\/assets\/[^/]+\/holds$/u),
    readGrants: matching('POST', /^\/v1\/storage\/assets\/[^/]+\/read-grants$/u),
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
