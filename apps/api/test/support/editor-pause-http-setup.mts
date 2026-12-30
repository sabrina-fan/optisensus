import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { uploadNewAsset } from './assets-http-flow.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import {
  createEditorGroup,
  editorStateOf,
  initEditor,
  requestEditor,
  type EditorGroup,
} from './editor-http-flow.mts'
import { pauseTrimMedia, type PauseTrimMedia, type PauseAudio } from './editor-pause-media.mts'

export type PauseCutPointView = {
  id: string
  silenceStartMs: number
  silenceEndMs: number
  cutStartMs: number
  cutEndMs: number
  fromFrame: number
  toFrame: number
  status: string
  reasons: string[]
}

export type PauseAnalysisView = {
  analysisId: string
  sourceAssetId: string
  sourceVersionId: string
  sourceDurationMs: number
  speechAnalysisId: string
  options: { noiseDb: number; minDurationMs: number }
  evidence: {
    audio: { original: { durationMs: number } }
    silence: { intervals: { beginMs: number; endMs: number }[]; totalMs: number }
    voice: { intervals: { beginMs: number; endMs: number }[]; totalMs: number }
    localVoice: { intervals: { beginMs: number; endMs: number }[]; totalMs: number }
    review: { required: boolean; reasons: string[] }
  }
  cutPoints: PauseCutPointView[]
  createdAt: string
}

export type PauseSeed = {
  target: EditorGroup
  media: PauseTrimMedia
  source: Awaited<ReturnType<typeof uploadNewAsset>>
  image: Awaited<ReturnType<typeof uploadNewAsset>>
}

export const INITIAL_SUBTITLES = [
  { id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '开场口播' },
  { id: 'sub_outro', fromFrame: 130, toFrame: 160, text: '后段口播' },
]

export const REVISED_SUBTITLES = [
  { id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '替换后的开场口播' },
  { id: 'sub_outro', fromFrame: 130, toFrame: 160, text: '后段口播' },
]

export function analysisOf(
  response: { status: number; text: string; body: unknown },
  status = 201,
): PauseAnalysisView {
  assert.equal(response.status, status, `停顿分析响应异常: ${response.text}`)
  const body = response.body as { status?: string; analysis?: PauseAnalysisView }
  assert.equal(body.status, 'ok')
  assert.ok(body.analysis, '响应应包含 analysis')
  return body.analysis
}

async function uploadVideo(
  ctx: FlowContext,
  target: EditorGroup,
  media: PauseTrimMedia,
  name = '合成口播视频',
): Promise<Awaited<ReturnType<typeof uploadNewAsset>>> {
  return uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    bytes: media.sourceMp4,
    name,
    category: 'video',
    purpose: 'source',
  })
}

async function uploadImage(
  ctx: FlowContext,
  target: EditorGroup,
  media: PauseTrimMedia,
): Promise<Awaited<ReturnType<typeof uploadNewAsset>>> {
  return uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'replacement.png',
    contentType: 'image/png',
    bytes: media.sourceImage,
    name: '替换首秒图',
    category: 'image',
    purpose: 'reference',
  })
}

export async function seedSource(
  ctx: FlowContext,
  label: string,
  audio: PauseAudio = 'tone',
): Promise<PauseSeed> {
  const target = await createEditorGroup(ctx, label)
  const media = await pauseTrimMedia(audio)
  const source = await uploadVideo(ctx, target, media)
  const image = await uploadImage(ctx, target, media)
  const initialized = await initEditor(ctx, target, {
    source: { assetId: source.asset.id, versionId: source.version.versionId },
    width: 360,
    height: 640,
    fps: 30,
    frameCount: 180,
    subtitles: INITIAL_SUBTITLES,
  })
  const state = editorStateOf(initialized, 201)
  assert.equal(state.currentRevision, 0)
  assert.equal(state.active?.summary.frameCount, 180)
  assert.equal(state.active?.summary.pauseTrim?.enabled, false)
  assert.equal(state.active?.summary.pauseTrim?.outputFrameCount, 180)
  assert.equal(state.active?.snapshot.pauseTrim?.enabled, false)
  assert.equal(state.active?.snapshot.audio.preserved, true)
  return { target, media, source, image }
}

function assertMainAnalysis(analysis: PauseAnalysisView, seed: PauseSeed): void {
  assert.match(analysis.analysisId, /^pta_/u)
  assert.match(analysis.speechAnalysisId, /^spa_/u)
  assert.equal(analysis.sourceAssetId, seed.source.asset.id)
  assert.equal(analysis.sourceVersionId, seed.source.version.versionId)
  assert.equal(analysis.sourceDurationMs, 6000)
  assert.deepEqual(analysis.options, { noiseDb: -45, minDurationMs: 620 })
  assert.equal(analysis.evidence.audio.original.durationMs, 6000)
  assert.deepEqual(analysis.evidence.silence.intervals, [{ beginMs: 1500, endMs: 4000 }])
  assert.equal(analysis.evidence.voice.totalMs, 3120)
  assert.equal(analysis.evidence.localVoice.totalMs, 3120)
  assert.equal(analysis.evidence.review.required, false)
  assert.deepEqual(analysis.cutPoints, [
    {
      id: 'ptc_1_1700_3800',
      silenceStartMs: 1500,
      silenceEndMs: 4000,
      cutStartMs: 1700,
      cutEndMs: 3800,
      fromFrame: 51,
      toFrame: 114,
      status: 'pending',
      reasons: [],
    },
  ])
}

function assertSpeechSubmit(env: ApiHttpTestEnvironment, seed: PauseSeed): void {
  const submit = env.modelsSimulator?.requests.find(
    (record) => record.method === 'POST' && record.path === '/v1/speech/analyses',
  )
  assert.ok(submit, '应调用服务端语音分析')
  const submitBody = submit.body as {
    normalization: { sampleRate: number; channels: number }
    model: { purpose: string; profileKey: string }
    analysis: { silence: { noiseDb: number; minDurationMs: number } }
    source: { readGrant: { sha256: string; byteSize: number; objectVersion: string } }
  }
  assert.deepEqual(submitBody.normalization, { sampleRate: 16000, channels: 1 })
  assert.equal(submitBody.model.purpose, 'speech.analyze')
  assert.equal(submitBody.model.profileKey, 'analysis-default')
  assert.deepEqual(submitBody.analysis.silence, { noiseDb: -45, minDurationMs: 620 })
  assert.equal(submitBody.source.readGrant.objectVersion, seed.source.version.versionId)
  assert.equal(submitBody.source.readGrant.byteSize, seed.media.sourceMp4.length)
  assert.match(submitBody.source.readGrant.sha256, /^[0-9a-f]{64}$/u)
}

export async function createMainAnalysis(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  seed: PauseSeed,
): Promise<PauseAnalysisView> {
  const response = await requestEditor(
    ctx,
    seed.target.group,
    seed.target.project.id,
    '/pause-trim/analyses',
    { method: 'POST', body: {} },
  )
  const analysis = analysisOf(response, 201)
  assertMainAnalysis(analysis, seed)
  assertSpeechSubmit(env, seed)
  const fetched = analysisOf(
    await requestEditor(
      ctx,
      seed.target.group,
      seed.target.project.id,
      `/pause-trim/analyses/${analysis.analysisId}`,
    ),
    200,
  )
  assert.deepEqual(fetched.cutPoints, analysis.cutPoints)
  assert.equal(fetched.speechAnalysisId, analysis.speechAnalysisId)
  return analysis
}
