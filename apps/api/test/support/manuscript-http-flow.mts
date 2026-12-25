import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import {
  createEditorGroup,
  uploadEditorImage,
  uploadEditorVideo,
  type EditorAssetUpload,
  type EditorGroup,
} from './editor-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import type {
  ManuscriptAnalysis,
  ManuscriptRevisionDetail,
  ManuscriptState,
} from '../../src/manuscript/types.ts'

export type ManuscriptTarget = EditorGroup
export type ManuscriptUpload = EditorAssetUpload

export function manuscriptPath(group: SyntheticGroup, projectId: string, suffix = ''): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/manuscripts${suffix}`
}

export async function createManuscriptTarget(
  ctx: FlowContext,
  label: string,
  workbench: SyntheticGroup['workbench'] = 'cy',
): Promise<ManuscriptTarget> {
  return createEditorGroup(ctx, label, workbench)
}

export async function uploadManuscriptImage(
  ctx: FlowContext,
  target: ManuscriptTarget,
  seed: number,
  name = `插图 ${seed}`,
): Promise<ManuscriptUpload> {
  return uploadEditorImage(ctx, target, seed, name)
}

export async function uploadManuscriptVideo(
  ctx: FlowContext,
  target: ManuscriptTarget,
): Promise<ManuscriptUpload> {
  return uploadEditorVideo(ctx, target)
}

export async function requestManuscript(
  ctx: FlowContext,
  group: SyntheticGroup,
  projectId: string,
  path: string,
  options: { method?: string; cookie?: string | null; body?: unknown } = {},
): Promise<ApiResponse> {
  const cookie = options.cookie === undefined ? group.account.cookie : options.cookie
  return ctx.client.request(manuscriptPath(group, projectId, path), {
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(cookie === null ? {} : { cookie }),
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

export function manuscriptStateOf(response: ApiResponse, status: number): ManuscriptState {
  assert.equal(response.status, status, `原稿校对响应异常: ${response.text}`)
  const body = response.body as { status?: string; manuscript?: ManuscriptState }
  assert.equal(body.status, 'ok')
  assert.ok(body.manuscript, '响应应包含 manuscript')
  return body.manuscript
}

export function manuscriptDetailOf(response: ApiResponse, status = 200): ManuscriptRevisionDetail {
  assert.equal(response.status, status, `原稿修订响应异常: ${response.text}`)
  const body = response.body as { status?: string; detail?: ManuscriptRevisionDetail }
  assert.equal(body.status, 'ok')
  assert.ok(body.detail, '响应应包含 detail')
  return body.detail
}

export function manuscriptAnalysisOf(response: ApiResponse, status = 200): ManuscriptAnalysis {
  assert.equal(response.status, status, `原稿分析响应异常: ${response.text}`)
  const body = response.body as { status?: string; analysis?: ManuscriptAnalysis }
  assert.equal(body.status, 'ok')
  assert.ok(body.analysis, '响应应包含 analysis')
  return body.analysis
}

export function manuscriptErrorCode(response: ApiResponse): string {
  const body = response.body as { code?: unknown }
  assert.equal(typeof body.code, 'string', `错误响应应包含 code: ${response.text}`)
  return body.code as string
}
