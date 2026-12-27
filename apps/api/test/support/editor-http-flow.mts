import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { createApiClient } from './identity-http-client.mts'
import { makeSyntheticMp4, makeSyntheticPng } from './popost-fixtures.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  sessionSecret,
  type FlowContext,
} from './identity-http-fixtures.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { uploadNewAsset, type AssetView, type AssetVersionView } from './assets-http-flow.mts'
import {
  createSyntheticGroup,
  createNamedProject,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'

export type EditorGroup = {
  group: SyntheticGroup
  project: ProjectIdentity
}

export type EditorAssetUpload = { asset: AssetView; version: AssetVersionView }

type EditorPauseTrimView = {
  enabled: boolean
  analysisId?: string
  appliedCutCount: number
  removedFrames: number
  sourceFrameCount: number
  outputFrameCount: number
  sourceDurationSeconds: number
  outputDurationSeconds: number
  cuts: {
    id: string
    silenceStartMs: number
    silenceEndMs: number
    cutStartMs: number
    cutEndMs: number
    fromFrame: number
    toFrame: number
    outputFromFrame: number
    outputToFrame: number
    removedFrames: number
  }[]
}

type EditorSummaryView = {
  revision: number
  kind: string
  description: string
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  source: { assetId: string; versionId: string; name: string; kind: string }
  audio: {
    trackId: string
    source: string
    assetId: string
    versionId: string
    fileName: string
    preserved: boolean
  }
  replacementCount: number
  replacements: {
    fromFrame: number
    toFrame: number
    startSeconds: number
    endSeconds: number
    assetId: string
    versionId: string
    name: string
    kind: string
  }[]
  subtitleCount: number
  subtitles: {
    fromFrame: number
    toFrame: number
    startSeconds: number
    endSeconds: number
    text: string
    outputFromFrame?: number
    outputToFrame?: number
    outputStartSeconds?: number
    outputEndSeconds?: number
  }[]
  pauseTrim?: EditorPauseTrimView
}

type EditorPreviewView = {
  revision: number
  width: number
  height: number
  fps: number
  frameCount: number
  durationSeconds: number
  source: { assetId: string; versionId: string; kind: string }
  audio: EditorSummaryView['audio']
  subtitles: {
    id: string
    fromFrame: number
    toFrame: number
    text: string
    startSeconds: number
    endSeconds: number
    outputFromFrame?: number
    outputToFrame?: number
    outputStartSeconds?: number
    outputEndSeconds?: number
  }[]
  segments: {
    kind: string
    fromFrame: number
    toFrame: number
    startSeconds: number
    endSeconds: number
    asset: { assetId: string; versionId: string; kind: string }
    sourceIn?: number
    sourceFrames?: number
    endMode?: string
  }[]
  pauseTrim?: EditorPauseTrimView
}

type EditorSnapshotView = {
  formatVersion: number
  source: {
    nodeId: string
    assetId?: string
    asset: { assetId: string; versionId: string; kind: string }
    width: number
    height: number
    fps: number
    frameCount: number
  }
  audio: EditorSummaryView['audio']
  replacements: {
    nodeId: string
    instance: string
    fromFrame: number
    toFrame: number
    asset: { assetId: string; versionId: string; kind: string }
    sourceIn?: number
    sourceFrames?: number
    endMode?: string
  }[]
  subtitles: { id: string; fromFrame: number; toFrame: number; text: string }[]
  pauseTrim?: {
    enabled: boolean
    analysisId?: string
    appliedCutIds: string[]
    cuts: {
      id: string
      silenceStartMs: number
      silenceEndMs: number
      cutStartMs: number
      cutEndMs: number
      fromFrame: number
      toFrame: number
    }[]
  }
}

export type EditorDetailView = {
  revision: number
  summary: EditorSummaryView
  snapshot: EditorSnapshotView
  preview: EditorPreviewView
}

export type EditorStateView = {
  initialized: boolean
  currentRevision: number | null
  revisions: EditorSummaryView[]
  active: EditorDetailView | null
}

function editorPath(group: SyntheticGroup, projectId: string, suffix = ''): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/editor${suffix}`
}

export async function createEditorGroup(
  ctx: FlowContext,
  label: string,
  workbench: SyntheticGroup['workbench'] = 'cy',
): Promise<EditorGroup> {
  const group = await createSyntheticGroup(ctx, label, workbench)
  const project = await createNamedProject(ctx, group, `合成剪辑工程 ${label}`)
  return { group, project }
}

export async function uploadEditorVideo(
  ctx: FlowContext,
  target: EditorGroup,
  name = '源口播视频',
): Promise<EditorAssetUpload> {
  const uploaded = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    bytes: makeSyntheticMp4({ seconds: 2 }),
    name,
    category: 'video',
    purpose: 'source',
  })
  return { asset: uploaded.asset, version: uploaded.version }
}

export async function uploadEditorImage(
  ctx: FlowContext,
  target: EditorGroup,
  seed: number,
  name = `替换图片 ${seed}`,
): Promise<EditorAssetUpload> {
  const uploaded = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: `replacement-${seed}.png`,
    contentType: 'image/png',
    bytes: makeSyntheticPng(64, 64, String(seed)),
    name,
    category: 'image',
    purpose: 'reference',
  })
  return { asset: uploaded.asset, version: uploaded.version }
}

export function editorStateOf(response: ApiResponse, status: number): EditorStateView {
  assert.equal(response.status, status, `工程剪辑响应异常: ${response.text}`)
  const body = response.body as { status?: string; editor?: EditorStateView }
  assert.equal(body.status, 'ok')
  assert.ok(body.editor, '响应应包含 editor')
  return body.editor
}

export function editorDetailOf(response: ApiResponse, status = 200): EditorDetailView {
  assert.equal(response.status, status, `工程修订响应异常: ${response.text}`)
  const body = response.body as { status?: string; detail?: EditorDetailView }
  assert.equal(body.status, 'ok')
  assert.ok(body.detail, '响应应包含 detail')
  return body.detail
}

export function errorCodeOf(response: ApiResponse): string {
  const body = response.body as { code?: unknown }
  assert.equal(typeof body.code, 'string', `错误响应应包含 code: ${response.text}`)
  return body.code as string
}

export async function requestEditor(
  ctx: FlowContext,
  group: SyntheticGroup,
  projectId: string,
  path: string,
  options: { method?: string; cookie?: string | null; body?: unknown } = {},
): Promise<ApiResponse> {
  const cookie = options.cookie === undefined ? group.account.cookie : options.cookie
  return ctx.client.request(editorPath(group, projectId, path), {
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(cookie === null ? {} : { cookie }),
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

export async function initEditor(
  ctx: FlowContext,
  target: EditorGroup,
  input: {
    source: { assetId: string; versionId: string }
    width: number
    height: number
    fps: number
    frameCount: number
    subtitles: { id?: string; fromFrame: number; toFrame: number; text: string }[]
  },
): Promise<ApiResponse> {
  return requestEditor(ctx, target.group, target.project.id, '/init', {
    method: 'POST',
    cookie: target.group.account.cookie,
    body: input,
  })
}

export async function saveEditorRevision(
  ctx: FlowContext,
  target: EditorGroup,
  input: {
    expectedRevision: number
    replacements: {
      nodeId?: string
      instance?: string
      fromFrame: number
      toFrame: number
      assetId: string
      versionId: string
      sourceIn?: number
      sourceFrames?: number
      endMode?: string
    }[]
    subtitles: { id?: string; fromFrame: number; toFrame: number; text: string }[]
    pauseTrim?: {
      enabled: boolean
      analysisId?: string
      confirmedCutPointIds?: string[]
    }
  },
): Promise<ApiResponse> {
  return requestEditor(ctx, target.group, target.project.id, '/revisions', {
    method: 'POST',
    cookie: target.group.account.cookie,
    body: input,
  })
}

export function editorContext(env: ApiHttpTestEnvironment): FlowContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}
