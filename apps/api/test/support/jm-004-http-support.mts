import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import { putPart, sha256Hex, splitParts } from './assets-http-flow.mts'
import { createTask, jmSend, jmTaskPath, taskBody, taskOf } from './jm-http-flow.mts'
import {
  speechProfileParameters,
  syntheticBenchmarkBytes,
  syntheticBenchmarkContentType,
  syntheticBenchmarkFileName,
} from './jm-004-transcription-fixtures.mts'
import type { JmReadGrantView, JmTaskView } from './jm-http-types.mts'

export type JmBenchmarkUploadHttpView = {
  uploadId: string
  status: string
  fileName: string
  contentType: string
  byteSize: number
  retentionClass: string
  partSizeBytes: number
  partCount: number
  uploadedParts: { partNumber: number; byteSize: number; sha256: string }[]
  expiresAt: string
  graceUntil: string
  uploadGrant?: { url: string; method: string; expiresAt: string }
  versionId?: string
}

export type JmBenchmarkHttpView = {
  durationSeconds: number | null
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  createdAt: string
  updatedAt: string
}

export type JmTranscriptionHttpView = {
  status: string
  transcriptionId: string | null
  profileKey: string | null
  parameters: Record<string, unknown>
  transcribeModel: string
  keywords: string
  progress: {
    stage: string
    message: string
    startedAt: string
    stageStartedAt: string
    advancedAt: string
    updatedAt: string
    processedSeconds: number
    totalSeconds: number | null
    percent: number | null
  } | null
  originalText: string | null
  rawText: string | null
  beforePunctuation: string | null
  segments: {
    index: number
    text: string
    rawText: string
    beginMs: number | null
    endMs: number | null
    needsReview: boolean
    reasons: string[]
    uncertainWords: string[]
    timingGap: boolean
    timingReason: string | null
  }[]
  punctuationChanges: {
    position: number
    from: string
    to: string
    startMs: number | null
    endMs: number | null
    reason: string
  }[]
  timelineSummary: {
    schemaVersion: string
    sentenceCount: number
    wordCount: number
    gapCount: number
    repeatedLinesPreserved: boolean
  } | null
  reviewCount: number
  note: string
  error: { code: string; message: string } | null
  backups: { fileName: string; text: string; createdAt: string }[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type JmTranscriptionStateHttp = {
  transcription: JmTranscriptionHttpView | null
  benchmark: JmBenchmarkHttpView | null
}

export type JmPunctuationPreviewHttp = {
  text: string
  changed: boolean
  note: string
  changes: JmTranscriptionHttpView['punctuationChanges']
}

export function benchmarkPath(group: SyntheticGroup, projectId: string, taskId: string): string {
  return `${jmTaskPath(group, projectId)}/${taskId}/benchmark`
}

export function transcribePath(group: SyntheticGroup, projectId: string, taskId: string): string {
  return `${jmTaskPath(group, projectId)}/${taskId}/transcribe`
}

export function transcriptionPath(group: SyntheticGroup, projectId: string, taskId: string): string {
  return `${jmTaskPath(group, projectId)}/${taskId}/transcription`
}

function seedSpeechCredential(simulator: Mp005Simulator, namespace: string): void {
  simulator.seedCredential(namespace, {
    alias: 'vendor-speech',
    provider: 'http',
    mode: 'encrypted',
    secret: 'synthetic-secret-jm-speech',
  })
}

function seedSpeechTranscribeProfiles(simulator: Mp005Simulator, namespace: string): void {
  simulator.seedProfile(namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-primary',
    displayName: '合成语音转写模型',
    modelId: 'synthetic-speech-v1',
    provider: 'http',
    credentialAlias: 'vendor-speech',
    capabilities: ['speech.transcribe'],
    parameters: speechProfileParameters,
  })
  for (const [profileKey, displayName, modelId] of [
    ['speech-revoked', '合成撤权语音模型', 'synthetic-speech-revoked'],
    ['speech-disabled', '合成停用语音模型', 'synthetic-speech-disabled'],
    ['speech-expired', '合成过期语音模型', 'synthetic-speech-expired'],
  ] as const) {
    simulator.seedProfile(namespace, {
      purpose: 'speech.transcribe',
      profileKey,
      displayName,
      modelId,
      provider: 'http',
      credentialAlias: 'vendor-speech',
      capabilities: ['speech.transcribe'],
      parameters: speechProfileParameters,
    })
  }
  simulator.seedProfile(namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-draft',
    displayName: '合成未发布语音模型',
    modelId: 'synthetic-speech-draft',
    parameters: speechProfileParameters,
    published: false,
  })
  simulator.setAuthorization(namespace, 'speech-revoked', 'revoked', null)
  simulator.setAuthorization(namespace, 'speech-expired', 'active', '2020-01-01T00:00:00.000Z')
  simulator.setProfileEnabled(namespace, 'speech-disabled', false)
}

function seedSpeechAnalysisProfiles(simulator: Mp005Simulator, namespace: string): void {
  simulator.seedProfile(namespace, {
    purpose: 'speech.analyze',
    profileKey: 'speech-analysis-primary',
    displayName: '合成语音分析模型',
    modelId: 'synthetic-speech-analysis-v1',
    provider: 'http',
    credentialAlias: 'vendor-speech',
    capabilities: ['speech.analyze'],
    parameters: {},
  })
  for (const [profileKey, displayName, modelId] of [
    ['speech-analysis-revoked', '合成撤权语音分析模型', 'synthetic-speech-analysis-revoked'],
    ['speech-analysis-disabled', '合成停用语音分析模型', 'synthetic-speech-analysis-disabled'],
    ['speech-analysis-expired', '合成过期语音分析模型', 'synthetic-speech-analysis-expired'],
  ] as const) {
    simulator.seedProfile(namespace, {
      purpose: 'speech.analyze',
      profileKey,
      displayName,
      modelId,
      provider: 'http',
      credentialAlias: 'vendor-speech',
      capabilities: ['speech.analyze'],
      parameters: {},
    })
  }
  simulator.setAuthorization(namespace, 'speech-analysis-revoked', 'revoked', null)
  simulator.setAuthorization(namespace, 'speech-analysis-expired', 'active', '2020-01-01T00:00:00.000Z')
  simulator.setProfileEnabled(namespace, 'speech-analysis-disabled', false)
}

export function seedSpeechProfiles(simulator: Mp005Simulator, namespace: string): void {
  seedSpeechCredential(simulator, namespace)
  seedSpeechTranscribeProfiles(simulator, namespace)
  seedSpeechAnalysisProfiles(simulator, namespace)
}

export async function createTranscriptionTask(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity,
  overrides: Record<string, unknown> = {},
): Promise<JmTaskView> {
  const response = await createTask(
    ctx,
    group,
    project.id,
    taskBody({
      name: '转写样片任务',
      script: '旧校订稿',
      scene: '',
      speed: 1,
      budget: 100,
      ...overrides,
    }),
  )
  return taskOf(response, 201)
}

function uploadOf(response: ApiResponse, status: number): JmBenchmarkUploadHttpView {
  assert.equal(response.status, status, `对标视频上传响应异常: ${response.text}`)
  const body = response.body as { status?: string; upload?: JmBenchmarkUploadHttpView }
  assert.equal(body.status, 'ok')
  assert.ok(body.upload)
  return body.upload
}

export function benchmarkOf(response: ApiResponse, status = 200): JmBenchmarkHttpView | null {
  assert.equal(response.status, status, `对标视频响应异常: ${response.text}`)
  const body = response.body as { status?: string; benchmark?: JmBenchmarkHttpView | null }
  assert.equal(body.status, 'ok')
  return body.benchmark ?? null
}

export async function startBenchmarkUpload(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  input: { fileName: string; contentType: string; byteSize: number } = {
    fileName: syntheticBenchmarkFileName,
    contentType: syntheticBenchmarkContentType,
    byteSize: syntheticBenchmarkBytes.length,
  },
): Promise<JmBenchmarkUploadHttpView> {
  const response = await jmSend(
    ctx,
    group,
    'POST',
    `${benchmarkPath(group, projectId, taskId)}/uploads`,
    input,
  )
  return uploadOf(response, 201)
}

export async function uploadBenchmarkParts(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  bytes: Buffer = syntheticBenchmarkBytes,
): Promise<{ upload: JmBenchmarkUploadHttpView; benchmark: JmBenchmarkHttpView }> {
  const upload = await startBenchmarkUpload(ctx, group, projectId, taskId, {
    fileName: syntheticBenchmarkFileName,
    contentType: syntheticBenchmarkContentType,
    byteSize: bytes.length,
  })
  assert.ok(upload.uploadGrant)
  const parts = splitParts(bytes, upload.partSizeBytes)
  assert.equal(parts.length, upload.partCount)
  for (const [index, part] of parts.entries()) {
    const put = await putPart(upload.uploadGrant.url, index + 1, part, upload.contentType)
    assert.equal(put.status, 200, `分片 ${index + 1} 上传失败: ${put.text}`)
  }
  const completed = await jmSend(
    ctx,
    group,
    'POST',
    `${benchmarkPath(group, projectId, taskId)}/uploads/${upload.uploadId}/complete`,
    { sha256: sha256Hex(bytes) },
  )
  assert.equal(completed.status, 201, `完成对标视频上传失败: ${completed.text}`)
  const body = completed.body as { status?: string; benchmark?: JmBenchmarkHttpView }
  assert.equal(body.status, 'ok')
  assert.ok(body.benchmark)
  return { upload, benchmark: body.benchmark }
}

export async function uploadBenchmark(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  bytes: Buffer = syntheticBenchmarkBytes,
): Promise<JmBenchmarkHttpView> {
  return (await uploadBenchmarkParts(ctx, group, projectId, taskId, bytes)).benchmark
}

export async function readBenchmark(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
): Promise<JmBenchmarkHttpView | null> {
  return benchmarkOf(await jmSend(ctx, group, 'GET', benchmarkPath(group, projectId, taskId)))
}

export async function issueBenchmarkGrant(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${benchmarkPath(group, projectId, taskId)}/read-grants`, body)
}

export async function grantOfResponse(response: ApiResponse, status = 200): Promise<JmReadGrantView> {
  assert.equal(response.status, status, `读取授权响应异常: ${response.text}`)
  const body = response.body as { status?: string; grant?: JmReadGrantView }
  assert.equal(body.status, 'ok')
  assert.ok(body.grant)
  return body.grant
}

export async function transcribe(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', transcribePath(group, projectId, taskId), body)
}

export function transcriptionOf(response: ApiResponse, status: number): JmTranscriptionHttpView {
  assert.equal(response.status, status, `转写响应异常: ${response.text}`)
  const body = response.body as { status?: string; transcription?: JmTranscriptionHttpView }
  assert.equal(body.status, 'ok')
  assert.ok(body.transcription)
  return body.transcription
}

function transcriptionStateOf(response: ApiResponse, status = 200): JmTranscriptionStateHttp {
  assert.equal(response.status, status, `转写查询响应异常: ${response.text}`)
  const body = response.body as {
    status?: string
    transcription?: JmTranscriptionHttpView | null
    benchmark?: JmBenchmarkHttpView | null
  }
  assert.equal(body.status, 'ok')
  assert.ok(Object.hasOwn(body, 'transcription'))
  return { transcription: body.transcription ?? null, benchmark: body.benchmark ?? null }
}

export async function readTranscription(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
): Promise<JmTranscriptionStateHttp> {
  return transcriptionStateOf(await jmSend(ctx, group, 'GET', transcriptionPath(group, projectId, taskId)))
}

export async function previewPunctuation(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(
    ctx,
    group,
    'POST',
    `${transcriptionPath(group, projectId, taskId)}/punctuation-preview`,
    body,
  )
}

export function previewOf(response: ApiResponse, status = 200): JmPunctuationPreviewHttp {
  assert.equal(response.status, status, `标点预览响应异常: ${response.text}`)
  const body = response.body as JmPunctuationPreviewHttp & { status?: string }
  assert.equal(body.status, 'ok')
  return { text: body.text, changed: body.changed, note: body.note, changes: body.changes }
}
