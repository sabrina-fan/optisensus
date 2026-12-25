import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { EditorGroup, EditorStateView } from './editor-http-flow.mts'
import { requestEditor } from './editor-http-flow.mts'
import { createActiveAccount, projectsPath } from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'

export {
  deliveryMedia,
  extractAndVerifyPackage,
  probeVideoBytes,
  sha256Of,
  type DeliveryMedia,
  type ExtractedPackage,
  type PackageManifest,
  type VideoProbe,
} from './editor-delivery-media.mts'
import { sha256Of } from './editor-delivery-media.mts'

export type DeliveryGroup = {
  group: SyntheticGroup
  project: ProjectIdentity
}

export async function createDeliveryGroup(
  ctx: FlowContext,
  label: string,
  workbench: SyntheticGroup['workbench'] = 'cy',
): Promise<DeliveryGroup> {
  const group = await createSyntheticGroup(ctx, label, workbench)
  const project = await createNamedProject(ctx, group, `交接来源 ${label}`)
  return { group, project }
}

export type HandoffPayload = {
  sourceKind: 'auto-edit' | 'book-draft'
  sourceId: string
  sourceVersion: number
  sourceTitle: string
  sourceAsset: { assetId: string; versionId: string }
  width: number
  height: number
  fps: number
  frameCount: number
  subtitles: { id?: string; fromFrame: number; toFrame: number; text: string }[]
  bookId?: string
  projectName?: string
}

export function handoffPayloadOf(input: {
  kind: HandoffPayload['sourceKind']
  sourceId: string
  sourceVersion?: number
  sourceTitle: string
  asset: { id: string }
  version: { versionId: string }
  bookId?: string
  projectName?: string
  subtitles?: HandoffPayload['subtitles']
}): HandoffPayload {
  return {
    sourceKind: input.kind,
    sourceId: input.sourceId,
    sourceVersion: input.sourceVersion ?? 1,
    sourceTitle: input.sourceTitle,
    sourceAsset: { assetId: input.asset.id, versionId: input.version.versionId },
    width: 320,
    height: 568,
    fps: 24,
    frameCount: 48,
    subtitles: input.subtitles ?? [
      { fromFrame: 0, toFrame: 12, text: '开场字幕' },
      { fromFrame: 24, toFrame: 36, text: '第二句' },
    ],
    ...(input.bookId === undefined ? {} : { bookId: input.bookId }),
    ...(input.projectName === undefined ? {} : { projectName: input.projectName }),
  }
}

export type HandoffView = {
  id: string
  sourceKind: 'auto-edit' | 'book-draft'
  sourceId: string
  sourceVersion: number
  sourceTitle: string
  sourceProjectId: string
  sourceAsset: { assetId: string; versionId: string; fileName: string }
  targetProjectId: string
  targetProjectName: string
  metadata: {
    module: string
    book?: { bookId: string; title: string; version: number; pageCount: number; coverPage: number }
  }
  createdAt: string
  createdByUserId: string
  relation: 'source' | 'target' | 'both'
}

export type HandoffResult = {
  reused: boolean
  handoff: HandoffView
  project: { id: string; name: string; canWrite: boolean }
  editor: EditorStateView
}

export function handoffResultOf(response: ApiResponse, status: number): HandoffResult {
  assert.equal(response.status, status, `交接响应异常: ${response.text}`)
  const body = response.body as {
    status?: string
    reused?: boolean
    handoff?: HandoffView
    project?: HandoffResult['project']
    editor?: EditorStateView
  }
  assert.equal(body.status, 'ok')
  assert.equal(typeof body.reused, 'boolean')
  assert.ok(body.handoff)
  assert.ok(body.project)
  assert.ok(body.editor)
  assert.equal(body.project.id, body.handoff.targetProjectId)
  assert.equal(body.project.name, body.handoff.targetProjectName)
  assert.ok(body.project.id.startsWith('prj_'))
  assert.equal(body.editor.initialized, true)
  return body as HandoffResult
}

export function handoffListOf(response: ApiResponse): HandoffView[] {
  assert.equal(response.status, 200, `交接列表响应异常: ${response.text}`)
  const body = response.body as { status?: string; handoffs?: HandoffView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.handoffs))
  return body.handoffs
}

export type ExportItemView = {
  id: string
  kind: 'video' | 'subtitle' | 'project'
  status: 'pending' | 'ready' | 'failed'
  fileName: string
  contentType: string
  byteSize: number | null
  sha256: string | null
  platformVersionId: string | null
  errorCode: string | null
  errorMessage: string | null
  attemptCount: number
  createdAt: string
  updatedAt: string
}

export type ExportView = {
  id: string
  projectId: string
  revision: number
  createdAt: string
  createdByUserId: string
  summary: {
    revision: number
    description: string
    subtitleCount: number
    replacementCount: number
    frameCount?: number
    durationSeconds?: number
  }
  snapshot: {
    formatVersion: number
    source: {
      asset: { assetId: string; versionId: string }
      width: number
      height: number
      fps: number
      frameCount: number
    }
    audio: { versionId: string; preserved: boolean }
    replacements: { fromFrame: number; toFrame: number; asset: { assetId: string; versionId: string } }[]
    subtitles: { id: string; fromFrame: number; toFrame: number; text: string }[]
    pauseTrim?: {
      enabled: boolean
      analysisId?: string
      appliedCutIds: string[]
      cuts: { id: string; fromFrame: number; toFrame: number }[]
    }
  }
  items: ExportItemView[]
}

export function exportOf(response: ApiResponse, status: number): ExportView {
  assert.equal(response.status, status, `导出响应异常: ${response.text}`)
  const body = response.body as { status?: string; export?: ExportView }
  assert.equal(body.status, 'ok')
  assert.ok(body.export)
  assert.equal(body.export.items.length, 3)
  assert.deepEqual(
    body.export.items.map((item) => item.kind),
    ['video', 'subtitle', 'project'],
  )
  return body.export
}

export function exportListOf(response: ApiResponse): ExportView[] {
  assert.equal(response.status, 200, `导出历史响应异常: ${response.text}`)
  const body = response.body as { status?: string; exports?: ExportView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.exports))
  return body.exports
}

export function itemOf(view: ExportView, kind: ExportItemView['kind']): ExportItemView {
  const item = view.items.find((candidate) => candidate.kind === kind)
  assert.ok(item, `导出缺少 ${kind}`)
  return item
}

export async function errorOf(
  response: ApiResponse,
  expected: { status: number; code: string; includes?: string },
): Promise<void> {
  assert.equal(response.status, expected.status, `响应状态异常: ${response.text}`)
  const body = response.body as { code?: string; message?: string }
  assert.equal(body.code, expected.code, `错误码异常: ${response.text}`)
  assert.equal(typeof body.message, 'string')
  assert.ok(String(body.message).length > 0)
  if (expected.includes !== undefined) {
    assert.ok(
      String(body.message).includes(expected.includes),
      `错误提示应包含 ${expected.includes}: ${body.message}`,
    )
  }
}

export async function listedProjectIds(
  ctx: FlowContext,
  group: SyntheticGroup,
  cookie = group.account.cookie,
): Promise<string[]> {
  const response = await ctx.client.request(projectsPath(group.workspaceId, group.workbench), { cookie })
  assert.equal(response.status, 200, `工程列表响应异常: ${response.text}`)
  const body = response.body as { projects: { id: string; name: string }[] }
  return body.projects.map((project) => project.id)
}

export async function listedProjectNames(
  ctx: FlowContext,
  group: SyntheticGroup,
  cookie = group.account.cookie,
): Promise<string[]> {
  const response = await ctx.client.request(projectsPath(group.workspaceId, group.workbench), { cookie })
  assert.equal(response.status, 200)
  const body = response.body as { projects: { name: string }[] }
  return body.projects.map((project) => project.name)
}

export async function viewerAccount(
  ctx: FlowContext,
  group: SyntheticGroup,
  label: string,
): Promise<{ cookie: string; email: string }> {
  const account = await createActiveAccount(ctx, `cy016-${label}@example.test`, `CY016 ${label}`)
  const invited = await ctx.client.request(`/v1/workspaces/${group.workspaceId}/invitations`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { email: account.email, role: 'viewer' },
  })
  assert.equal(invited.status, 201)
  const invitationId = (invited.body as { invitation: { id: string } }).invitation.id
  const accepted = await ctx.client.request(`/v1/invitations/${invitationId}/accept`, {
    method: 'POST',
    cookie: account.cookie,
  })
  assert.equal(accepted.status, 200)
  return { cookie: account.cookie, email: account.email }
}

export function assertDownloadHeaders(
  response: ApiResponse,
  expected: { contentType: string; kind: string; fileName: string },
): void {
  assert.equal(response.status, 200, `下载响应异常: ${response.text}`)
  assert.ok((response.headers.get('content-type') ?? '').startsWith(expected.contentType))
  assert.ok((response.headers.get('content-disposition') ?? '').includes(expected.fileName))
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(response.headers.get('x-export-item-kind'), expected.kind)
  assert.ok(response.bytes.length > 0)
  const sha = response.headers.get('x-content-sha256')
  assert.equal(sha, sha256Of(response.bytes))
}

export function targetIdentityOf(result: HandoffResult): ProjectIdentity {
  return {
    id: result.project.id,
    name: result.project.name,
    version: 1,
    updatedAt: new Date().toISOString(),
    canWrite: result.project.canWrite,
  }
}

export function targetEditorOf(group: SyntheticGroup, result: HandoffResult): EditorGroup {
  return { group, project: targetIdentityOf(result) }
}

export async function downloadExportItem(
  ctx: FlowContext,
  group: SyntheticGroup,
  request: { projectId: string; exportId: string; itemId: string; cookie?: string },
): Promise<ApiResponse> {
  const path = `/exports/${request.exportId}/items/${request.itemId}/download`
  const options = request.cookie === undefined ? {} : { cookie: request.cookie }
  return requestEditor(ctx, group, request.projectId, path, options)
}
