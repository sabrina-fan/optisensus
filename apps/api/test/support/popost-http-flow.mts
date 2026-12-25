import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { createApiClient } from './identity-http-client.mts'
import type { TestSpace } from '@optisensus/database'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type PermissionContext,
} from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import type { WorkspaceRole } from '../../src/access-policy.ts'
import {
  makeSyntheticPng,
  makeWav,
  seedPlatformVersion,
  sha256Hex,
  speechAudioFixture,
} from './popost-fixtures.mts'

export { sha256Hex }

export type PopostTarget = {
  group: SyntheticGroup
  project: ProjectIdentity
}

export type PopostSceneSpec = {
  heading: string
  body: string
  narration: string | null
  seconds: number
  visualVersionId: string | null
  audioVersionId: string | null
}

export type PopostSpecInput = {
  format: 'video' | 'graphic'
  width?: number
  height?: number
  fps: 30
  style: 'dissolve' | 'signal'
  fontFamily: string
  script: string | null
  voice: { enabled: boolean; voice?: string; profileKey?: string; parameters?: Record<string, unknown> }
  scenes: PopostSceneSpec[]
}

export type PopostProjectView = {
  popostId: string
  name: string
  latestVersion: number
  createdAt: string
  updatedAt: string
}

export type PopostVersionSummary = {
  version: number
  name: string
  snapshotDigest: string
  createdAt: string
}

export type PopostVersionView = PopostVersionSummary & { spec: PopostSpecInput }

export type PopostPlayback = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export type PopostRenderView = {
  renderId: string
  popostId: string
  version: number
  requestKey: string
  kind: 'preview' | 'render'
  engine: 'self' | 'internal-popost'
  status: 'pending' | 'succeeded' | 'failed'
  attempt: number
  snapshotDigest: string
  planDigest: string
  outputVersionId: string | null
  outputSha256: string | null
  outputBytes: number | null
  fileName: string | null
  contentType: string | null
  manifest: Record<string, unknown>
  errorCode: string | null
  errorMessage: string | null
  createdAt: string
  updatedAt: string
  playback?: PopostPlayback
}

export type PopostDetail = {
  project: PopostProjectView
  version: PopostVersionView
  versions: PopostVersionSummary[]
  renders: PopostRenderView[]
}

export type PopostCreateResult = PopostDetail & { status: string; reused: boolean }
export type PopostRenderResult = { status: string; reused: boolean; render: PopostRenderView }

export type PopostManifestScene = {
  id: string
  index: number
  heading: string
  body: string
  narration: string | null
  seconds: number
  frames: number
  voiceSource: 'uploaded' | 'synthesized' | 'none'
  audio: Record<string, unknown> | null
  visual: Record<string, unknown> | null
  font: {
    requested: string
    rendered: string[]
    matched: boolean
    fallback: boolean
    approved: boolean
    license: string
  }
}

export type PopostManifest = {
  format: string
  version: number
  app: string
  kind: 'preview' | 'render'
  engine: string
  template: { id: string; version: number }
  snapshotDigest: string
  planDigest: string
  name: string
  spec: PopostSpecInput
  scenes: PopostManifestScene[]
  fonts: PopostManifestScene['font'][]
  durationSeconds: number
  frames: number
  width: number
  height: number
  fps: number
  versions: {
    engine: string
    engineVersion: string
    template: string
    sandbox: string
    ffmpeg: string
    ffprobe: string
    chromium: string
    node: string
  }
  tool: { compatibility: string; implementation: string; licenseNotice: string; internalUseOnly: boolean }
  license: Record<string, unknown>
  sandbox?: {
    runtime?: {
      scratchCleaned: boolean
      stageCleaned: boolean
      originalUnchanged: boolean
      networkBlocked: string[]
    }
  }
  checks?: Record<string, boolean>
  output: Record<string, unknown>
}

export function popostContextOf(input: {
  base: string
  space: TestSpace
  output: () => string
}): PermissionContext {
  return {
    client: createApiClient(input.base),
    authUrl: input.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: input.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: input.output,
    adminToken,
    sessionSecret,
    privatePem,
  }
}

export function popostContext(env: ApiHttpTestEnvironment): PermissionContext {
  return popostContextOf({
    base: env.base,
    space: env.space,
    output: () => env.running.output(),
  })
}

export function popostPath(
  group: SyntheticGroup,
  projectId: string,
  suffix = '',
  workbench: SyntheticGroup['workbench'] = group.workbench,
): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${workbench}/projects/${projectId}/popost${suffix}`
}

export function popostRequest(
  ctx: PermissionContext,
  target: PopostTarget,
  method: 'GET' | 'POST' | 'PATCH',
  suffix = '',
  ...extra: [body?: unknown, cookie?: string, workbench?: SyntheticGroup['workbench']]
): Promise<ApiResponse> {
  const [body, cookie = target.group.account.cookie, workbench] = extra
  return ctx.client.request(popostPath(target.group, target.project.id, suffix, workbench), {
    method,
    cookie,
    ...(body === undefined ? {} : { body }),
  })
}

export async function createPopostTarget(ctx: PermissionContext, label: string): Promise<PopostTarget> {
  const group = await createSyntheticGroup(ctx, `pp-${label}`, 'ic')
  const project = await createNamedProject(ctx, group, `场景 ${label}`)
  return { group, project }
}

export async function addPopostMember(
  ctx: PermissionContext,
  target: PopostTarget,
  label: string,
  role: WorkspaceRole,
): Promise<string> {
  const email = `pp-${label}-${role}@example.test`
  const account = await createActiveAccount(ctx, email, `PP ${label} ${role}`)
  const invitationId = await inviteMember(
    ctx,
    target.group.account.cookie,
    target.group.workspaceId,
    email,
    role,
  )
  await acceptInvitation(ctx, account.cookie, invitationId)
  return account.cookie
}

export type SampleSpecOptions = {
  visualVersionId?: string | null
  uploadedAudioVersionId?: string | null
  scene2VisualVersionId?: string | null
  scene2Narration?: string | null
  scene2Seconds?: number
  voiceEnabled?: boolean
  style?: 'dissolve' | 'signal'
  fontFamily?: string
  format?: 'video' | 'graphic'
  width?: number
  height?: number
  scenes?: PopostSceneSpec[]
}

function sampleVoice(enabled: boolean): PopostSpecInput['voice'] {
  if (!enabled) return { enabled: false, parameters: {} }
  return {
    enabled: true,
    voice: 'authorized-voice-a',
    profileKey: 'synthesis-default',
    parameters: { style: 'calm' },
  }
}

function sampleSize(
  options: SampleSpecOptions,
  format: 'video' | 'graphic',
): { width?: number; height?: number } {
  if (format === 'video') {
    return { width: options.width ?? 180, height: options.height ?? 320 }
  }
  return {
    ...(options.width === undefined ? {} : { width: options.width }),
    ...(options.height === undefined ? {} : { height: options.height }),
  }
}

function sampleScenes(options: SampleSpecOptions): PopostSceneSpec[] {
  return [
    {
      heading: '开场',
      body: '第一镜上传配音',
      narration: null,
      seconds: 1,
      visualVersionId: options.visualVersionId ?? null,
      audioVersionId: options.uploadedAudioVersionId ?? null,
    },
    {
      heading: '收束',
      body: '第二镜自动旁白',
      narration: options.scene2Narration ?? null,
      seconds: options.scene2Seconds ?? 1,
      visualVersionId: options.scene2VisualVersionId ?? null,
      audioVersionId: null,
    },
  ]
}

export function sampleSpec(options: SampleSpecOptions = {}): PopostSpecInput {
  const format = options.format ?? 'video'
  return {
    format,
    ...sampleSize(options, format),
    fps: 30,
    style: options.style ?? 'dissolve',
    fontFamily: options.fontFamily ?? 'Noto Sans CJK SC',
    script: format === 'graphic' ? '合成图文场景说明' : '合成竖屏场景短片',
    voice: sampleVoice(options.voiceEnabled ?? true),
    scenes: options.scenes ?? sampleScenes(options),
  }
}

export function seedSpeechProfile(simulator: Mp005Simulator, target: PopostTarget): void {
  seedLProfile(simulator, target.group.namespace, {
    profileKey: 'synthesis-default',
    modelId: 'vendor-l-speech-v1',
    purpose: 'speech.synthesize',
    capabilities: ['speech.synthesize'],
    parameters: {},
  })
}

export type SeededMedia = {
  visualVersionId: string
  uploadedAudioVersionId: string
  uploadedWav: Buffer
  synthWav: Buffer
  synthVersionId: string
}

export function seedMixMedia(
  env: ApiHttpTestEnvironment,
  simulator: Mp005Simulator,
  target: PopostTarget,
  label: string,
): SeededMedia {
  const namespace = target.group.namespace
  const visualVersionId = `av_pp_${label}_visual`
  const uploadedAudioVersionId = `av_pp_${label}_voice_upload`
  const synthVersionId = `av_pp_${label}_synth_audio`
  seedPlatformVersion(env.platform, namespace, {
    versionId: visualVersionId,
    bytes: makeSyntheticPng(360, 640, '合成背景'),
    contentType: 'image/png',
    fileName: 'visual.png',
  })
  const uploadedWav = makeWav({ seconds: 0.8, frequency: 330 })
  seedPlatformVersion(env.platform, namespace, {
    versionId: uploadedAudioVersionId,
    bytes: uploadedWav,
    contentType: 'audio/wav',
    fileName: 'uploaded.wav',
  })
  const synthWav = makeWav({ seconds: 1.8, frequency: 520 })
  seedPlatformVersion(env.platform, namespace, {
    versionId: synthVersionId,
    bytes: synthWav,
    contentType: 'audio/wav',
    fileName: 'synth.wav',
  })
  simulator.setSynthesisAudio(speechAudioFixture(synthVersionId, synthWav))
  return { visualVersionId, uploadedAudioVersionId, uploadedWav, synthWav, synthVersionId }
}

export async function createPopostProject(
  ctx: PermissionContext,
  target: PopostTarget,
  input: { requestKey: string; name: string; spec: unknown },
): Promise<PopostCreateResult> {
  return bodyOf<PopostCreateResult>(await popostRequest(ctx, target, 'POST', '/projects', input), 201)
}

export function bodyOf<T = Record<string, unknown>>(response: ApiResponse, status: number): T {
  assert.equal(response.status, status, response.text)
  return response.body as T
}

export function errorOf(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, response.text)
  const body = response.body as { code?: unknown; message?: unknown }
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
}

export function manifestOf(render: PopostRenderView): PopostManifest {
  return render.manifest as unknown as PopostManifest
}

export async function fetchGrantBytes(grant: { url: string }): Promise<Buffer> {
  assert.match(grant.url, /^http:\/\/127\.0\.0\.1:/u)
  const response = await fetch(grant.url)
  assert.equal(response.status, 200)
  return Buffer.from(await response.arrayBuffer())
}

export async function fetchPlaybackBytes(
  render: PopostRenderView,
  expectedContentType: string,
): Promise<Buffer> {
  assert.ok(render.playback)
  assert.equal(render.playback.method, 'GET')
  assert.equal(render.playback.purpose, 'preview')
  assert.equal(render.playback.versionId, render.outputVersionId)
  assert.ok(!Number.isNaN(Date.parse(render.playback.expiresAt)))
  const response = await fetch(render.playback.url)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), expectedContentType)
  return Buffer.from(await response.arrayBuffer())
}

export function speechRequestsOf(simulator: Mp005Simulator): Record<string, unknown>[] {
  return simulator.requests
    .filter((entry) => entry.method === 'POST' && entry.path === '/v1/speech/syntheses')
    .map((entry) => entry.body as Record<string, unknown>)
}
