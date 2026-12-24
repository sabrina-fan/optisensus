import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createNamedProject, type ProjectIdentity, type SyntheticGroup } from './projects-http-flow.mts'

export type AssetVersionView = {
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  versionNumber: number
  createdAt: string
}

export type AssetReferenceView = {
  id: string
  assetId: string
  projectId: string
  versionId: string
  state: string
  publishable: boolean
  createdAt: string
  updatedAt: string
}

export type AssetView = {
  id: string
  projectId: string
  name: string
  category: string
  purpose: string
  status: string
  versionCount: number
  canWrite: boolean
  currentVersion: AssetVersionView | null
}

export type AssetDetailView = AssetView & {
  versions: AssetVersionView[]
  reference: AssetReferenceView | null
}

export type UploadTicket = {
  uploadId: string
  status: string
  fileName: string
  contentType: string
  byteSize: number
  partSizeBytes: number
  partCount: number
  uploadedParts: { partNumber: number; byteSize: number; sha256: string }[]
  expiresAt: string
  uploadGrant: { url: string; method: string; expiresAt: string }
}

export function assetProjectsPath(group: SyntheticGroup, projectId: string): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}`
}

export function assetsPath(group: SyntheticGroup, projectId: string): string {
  return `${assetProjectsPath(group, projectId)}/assets`
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function syntheticPng(seed: number, length = 24): Buffer {
  assert.ok(length >= 10)
  const bytes = Buffer.alloc(length, seed % 251)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0)
  bytes.writeUInt32BE(seed >>> 0, 8)
  return bytes
}

export function uploadTicketOf(response: ApiResponse, status = 201): UploadTicket {
  assert.equal(response.status, status, `上传会话响应异常: ${response.text}`)
  const body = response.body as { status?: string; upload?: Record<string, unknown> }
  assert.equal(body.status, 'ok')
  assert.ok(body.upload, '响应应包含 upload')
  const upload = body.upload
  assert.equal(typeof upload.uploadId, 'string')
  assert.match(String(upload.uploadId), /^upl_/u)
  assert.equal(typeof upload.partSizeBytes, 'number')
  assert.equal(typeof upload.partCount, 'number')
  const grant = upload.uploadGrant as Record<string, unknown> | undefined
  assert.ok(grant, '响应应包含 uploadGrant')
  assert.equal(grant.method, 'PUT')
  assert.equal(typeof grant.url, 'string')
  assert.equal(typeof grant.expiresAt, 'string')
  assert.ok(!String(grant.url).includes('final/'))
  assert.ok(!String(grant.url).includes('parts/'))
  return upload as unknown as UploadTicket
}

export async function startAssetUpload(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  input: { fileName: string; contentType: string; byteSize: number },
): Promise<{ response: ApiResponse; ticket: UploadTicket }> {
  const response = await ctx.client.request(`${assetsPath(group, project.id)}/uploads`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: input,
  })
  return { response, ticket: uploadTicketOf(response) }
}

export async function putPart(
  url: string,
  partNumber: number,
  bytes: Buffer,
  contentType: string,
): Promise<{ status: number; body: unknown; text: string }> {
  const separator = url.includes('?') ? '&' : '?'
  const response = await fetch(`${url}${separator}partNumber=${partNumber}`, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: bytes as unknown as BodyInit,
  })
  const text = await response.text()
  let body: unknown = text
  try {
    body = JSON.parse(text)
  } catch {
    // 保留原始文本。
  }
  return { status: response.status, body, text }
}

export function splitParts(bytes: Buffer, partSizeBytes: number): Buffer[] {
  const parts: Buffer[] = []
  for (let offset = 0; offset < bytes.length; offset += partSizeBytes) {
    parts.push(bytes.subarray(offset, offset + partSizeBytes))
  }
  return parts
}

export async function uploadAllParts(
  ticket: UploadTicket,
  bytes: Buffer,
  contentType: string,
): Promise<void> {
  const parts = splitParts(bytes, ticket.partSizeBytes)
  assert.equal(parts.length, ticket.partCount)
  for (const [index, part] of parts.entries()) {
    const uploaded = await putPart(ticket.uploadGrant.url, index + 1, part, contentType)
    assert.equal(uploaded.status, 200, `分片 ${index + 1} 上传失败: ${uploaded.text}`)
  }
}

type CompleteBody = {
  sha256: string
  name: string
  category: string
  purpose: string
  assetId?: string
}

type CompleteRequest = {
  uploadId: string
  body: CompleteBody
  expectedStatus?: number
}

export async function completeAssetUpload(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  ...args: [request: CompleteRequest] | [uploadId: string, body: CompleteBody, expectedStatus?: number]
): Promise<ApiResponse> {
  const request =
    typeof args[0] === 'string'
      ? { uploadId: args[0], body: args[1], ...(args[2] === undefined ? {} : { expectedStatus: args[2] }) }
      : args[0]
  const response = await ctx.client.request(
    `${assetsPath(group, project.id)}/uploads/${request.uploadId}/complete`,
    {
      method: 'POST',
      cookie: group.account.cookie,
      body: request.body,
    },
  )
  assert.equal(response.status, request.expectedStatus ?? 201)
  return response
}

export function assetOf(response: ApiResponse, status = 200): AssetView {
  assert.equal(response.status, status)
  const body = response.body as { status?: string; asset?: AssetView }
  assert.equal(body.status, 'ok')
  assert.ok(body.asset, '响应应包含 asset')
  return body.asset
}

export function versionOf(response: ApiResponse, status = 200): AssetVersionView {
  assert.equal(response.status, status)
  const body = response.body as { status?: string; version?: AssetVersionView }
  assert.equal(body.status, 'ok')
  assert.ok(body.version, '响应应包含 version')
  return body.version
}

export function referenceOf(response: ApiResponse, status = 200): AssetReferenceView {
  assert.equal(response.status, status)
  const body = response.body as { status?: string; reference?: AssetReferenceView }
  assert.equal(body.status, 'ok')
  assert.ok(body.reference, '响应应包含 reference')
  return body.reference
}

export async function uploadNewAsset(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  input: {
    fileName: string
    contentType?: string
    bytes: Buffer
    name: string
    category: string
    purpose: string
    assetId?: string
  },
): Promise<{
  ticket: UploadTicket
  bytes: Buffer
  sha256: string
  response: ApiResponse
  asset: AssetView
  version: AssetVersionView
  reference: AssetReferenceView
}> {
  const contentType = input.contentType ?? 'image/png'
  const { ticket } = await startAssetUpload(ctx, group, project, {
    fileName: input.fileName,
    contentType,
    byteSize: input.bytes.length,
  })
  await uploadAllParts(ticket, input.bytes, contentType)
  const sha256 = sha256Hex(input.bytes)
  const response = await completeAssetUpload(ctx, group, project, {
    uploadId: ticket.uploadId,
    body: {
      sha256,
      name: input.name,
      category: input.category,
      purpose: input.purpose,
      ...(input.assetId === undefined ? {} : { assetId: input.assetId }),
    },
  })
  const body = response.body as {
    asset: AssetView
    version?: AssetVersionView
    reference?: AssetReferenceView
  }
  assert.equal(body.asset.id.startsWith('ast_'), true)
  const version = body.version ?? assetVersionFromAsset(body.asset)
  assert.ok(version, '完成响应应包含版本')
  const reference = body.reference
  assert.ok(reference, '首次完成响应应包含项目引用')
  return {
    ticket,
    bytes: input.bytes,
    sha256,
    response,
    asset: body.asset,
    version,
    reference,
  }
}

export type UploadedAsset = Awaited<ReturnType<typeof uploadNewAsset>>

function assetVersionFromAsset(asset: AssetView): AssetVersionView | undefined {
  return asset.currentVersion ?? undefined
}

export async function createGroupProject(
  ctx: PermissionContext,
  group: SyntheticGroup,
  name = '素材项目',
): Promise<ProjectIdentity> {
  return createNamedProject(ctx, group, name)
}

export async function getAssetDetail(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  assetId: string,
): Promise<ApiResponse> {
  return ctx.client.request(`${assetsPath(group, project.id)}/${assetId}`, {
    cookie: group.account.cookie,
  })
}

export async function listProjectAssets(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
): Promise<ApiResponse> {
  return ctx.client.request(assetsPath(group, project.id), {
    cookie: group.account.cookie,
  })
}

type ReadGrantRequest = { assetId: string; versionId: string; purpose?: 'preview' | 'transfer' }

export async function requestReadGrant(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  ...args:
    | [request: ReadGrantRequest]
    | [assetId: string, versionId: string, purpose?: 'preview' | 'transfer']
): Promise<ApiResponse> {
  const request =
    typeof args[0] === 'string'
      ? { assetId: args[0], versionId: args[1], ...(args[2] === undefined ? {} : { purpose: args[2] }) }
      : args[0]
  const purpose = request.purpose ?? 'preview'
  return ctx.client.request(
    `${assetsPath(group, project.id)}/${request.assetId}/versions/${request.versionId}/read-grants`,
    {
      method: 'POST',
      cookie: group.account.cookie,
      body: { purpose },
    },
  )
}

export async function readGrantBytes(
  response: ApiResponse,
  range?: string,
): Promise<{ status: number; bytes: Buffer; headers: Headers }> {
  assert.equal(response.status, 201)
  const grant = (response.body as { grant: { url: string; method: string; expiresAt: string } }).grant
  assert.equal(grant.method, 'GET')
  assert.equal(typeof grant.url, 'string')
  const fetched = await fetch(grant.url, {
    method: 'GET',
    headers: range === undefined ? {} : { Range: range },
  })
  const bytes = Buffer.from(await fetched.arrayBuffer())
  return { status: fetched.status, bytes, headers: fetched.headers }
}

export function assertNoAssetLeak(response: ApiResponse, forbidden: readonly string[] = []): void {
  const hiddenFields = [
    'ownerNamespace',
    'owner_namespace',
    'objectKey',
    'object_key',
    'storageKey',
    'storage_key',
    'bucketRoot',
    'signingSecret',
    'serviceJwt',
    'Authorization',
    'authorization',
  ]
  for (const field of hiddenFields) {
    assert.ok(!response.text.includes(field), `响应不得包含内部字段 ${field}`)
  }
  for (const text of forbidden) {
    assert.ok(!response.text.includes(text), `响应不得泄露 ${text}`)
  }
  assert.ok(!/final\/[0-9a-f]{8,}/u.test(response.text), '响应不得包含内部对象路径')
  assert.ok(!/parts\/[0-9a-f]{8,}/u.test(response.text), '响应不得包含分片对象路径')
  assert.ok(!/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/u.test(response.text), '响应不得回显服务令牌')
}
