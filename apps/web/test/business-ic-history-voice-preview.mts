import { createHash } from 'node:crypto'
import { sessionAccountKey } from '../lib/workbench-session-identity.ts'
import { ok, root, target } from './business-ic-canvas-offline.mts'
import {
  historyAccount,
  historyActor,
  historyProject,
  projectAccess,
  voiceProfiles,
} from './business-ic-history-voice-fixtures.mts'
import type { HistoryHttp } from './business-ic-history-voice-history.mts'

const media = 'https://media.invalid/voice.wav?sig=synthetic'

export const previewRejections = [
  ['source-version', 'access', 0, 0],
  ['profile-revoked', 'access', 0, 0],
  ['preview-202', 'error', 1, 0],
  ['synthesis-id', 'error', 1, 0],
  ['voice', 'error', 1, 0],
  ['invocation', 'error', 1, 0],
  ['audio-version', 'error', 1, 0],
  ['audio-digest', 'error', 1, 0],
  ['audio-size', 'error', 1, 0],
  ['audio-type', 'error', 1, 0],
  ['grant-method', 'error', 1, 0],
  ['grant-purpose', 'error', 1, 0],
  ['grant-version', 'error', 1, 0],
  ['grant-expired', 'error', 1, 0],
  ['grant-http', 'error', 1, 0],
  ['grant-credentials', 'error', 1, 0],
  ['media-status', 'error', 1, 1],
  ['media-type', 'error', 1, 1],
  ['media-length', 'error', 1, 1],
  ['media-short', 'error', 1, 1],
  ['media-digest', 'error', 1, 1],
  ['media-revoked', 'access', 1, 1],
  ['media-expired', 'error', 1, 1],
] as const

type Audio = { versionId: string; byteSize: number; contentType: string; sha256: string }
type PreviewScope = { accountKey: string; workspaceId: string; projectId: string }
type PreviewSource = { assetId: string; versionId: string; enrollmentProfileKey: string }
type PreviewOrder = { synthesisProfileKey: string; text: string; rate: number; idempotencyKey: string }
type Synthesis = {
  synthesisId: string
  status: string
  voice: string
  modelInvocationId: string
  profileKey: string
  purpose: string
  text: string
  rate: number
  audio: Audio
}
type PreviewState = {
  currentVersion: string
  cloneAuthorized: boolean
  previewPosts: number
  mediaReads: number
  mediaInit: RequestInit | undefined
  fault: string
  clockOffset: number
}

type PreviewFixture = {
  scope: PreviewScope
  source: PreviewSource
  selection: { scope: PreviewScope; source: PreviewSource }
  order: PreviewOrder
  audioBytes: Uint8Array<ArrayBuffer>
  audio: Audio
  originalSynthesis: Synthesis
  previewPath: string
  synthesizePath: string
  recoverPath: string
  assets: string
  profiles: ReturnType<typeof voiceProfiles>
}

function previewFixture(): PreviewFixture {
  const scope = { ...target, accountKey: sessionAccountKey('alice') }
  const source = { assetId: 'sample', versionId: 'v1', enrollmentProfileKey: 'enroll' }
  const order = {
    synthesisProfileKey: 'clone',
    text: '合成试听',
    rate: 1.25,
    idempotencyKey: 'order-original',
  }
  const audioBytes: Uint8Array<ArrayBuffer> = Uint8Array.from([82, 73, 70, 70, 1, 2, 3, 4])
  const digest = createHash('sha256').update(audioBytes).digest('hex')
  const audio = { versionId: 'out', byteSize: audioBytes.length, contentType: 'audio/wav', sha256: digest }
  const originalSynthesis: Synthesis = {
    synthesisId: 'syn-one',
    status: 'succeeded',
    voice: 'clone:inv_001',
    modelInvocationId: 'inv_001',
    profileKey: order.synthesisProfileKey,
    purpose: 'speech.synthesize',
    text: order.text,
    rate: order.rate,
    audio: { ...audio },
  }
  const base = historyProject + '/speech/voice-clones/'
  return {
    scope,
    source,
    selection: { scope, source },
    order,
    audioBytes,
    audio,
    originalSynthesis,
    previewPath: base + 'preview',
    synthesizePath: base + 'synthesize',
    recoverPath: base + 'recover',
    assets: historyProject + '/assets',
    profiles: voiceProfiles(),
  }
}

function mutateSynthesis(synthesis: Synthesis, fault: string): Synthesis {
  if (fault === 'synthesis-id') return { ...synthesis, synthesisId: 'syn-other' }
  if (fault === 'voice') return { ...synthesis, voice: 'clone:other' }
  if (fault === 'invocation') return { ...synthesis, modelInvocationId: 'inv_other' }
  if (fault === 'audio-version') return { ...synthesis, audio: { ...synthesis.audio, versionId: 'other' } }
  if (fault === 'audio-digest') return { ...synthesis, audio: { ...synthesis.audio, sha256: 'f'.repeat(64) } }
  if (fault === 'audio-size')
    return { ...synthesis, audio: { ...synthesis.audio, byteSize: synthesis.audio.byteSize + 1 } }
  if (fault === 'audio-type')
    return { ...synthesis, audio: { ...synthesis.audio, contentType: 'audio/mpeg' } }
  return synthesis
}

function grantFor(audio: Audio, fault: string) {
  const grant = {
    method: 'GET',
    purpose: 'preview',
    versionId: audio.versionId,
    url: media,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }
  if (fault === 'grant-method') grant.method = 'POST'
  if (fault === 'grant-purpose') grant.purpose = 'transfer'
  if (fault === 'grant-version') grant.versionId = 'other'
  if (fault === 'grant-expired') grant.expiresAt = '2000-01-01T00:00:00Z'
  if (fault === 'grant-http') grant.url = 'http://media.invalid/voice.wav'
  if (fault === 'grant-credentials') grant.url = 'https://user:pass@media.invalid/voice.wav'
  return grant
}

function replyPreviewBase(path: string, fixture: PreviewFixture, state: PreviewState) {
  if (path === historyAccount) return ok(historyActor)
  if (path === root + '/projects') return ok(projectAccess())
  if (path === historyProject + '/assets') {
    return ok({
      assets: [
        {
          id: fixture.source.assetId,
          name: '合成样本',
          projectId: target.projectId,
          status: 'active',
          canWrite: true,
          category: 'audio',
          currentVersion: { versionId: state.currentVersion, contentType: 'audio/wav' },
        },
      ],
    })
  }
  if (path === root + '/models/capabilities')
    return ok({ profiles: state.cloneAuthorized ? fixture.profiles : fixture.profiles.slice(0, 1) })
  if (path === fixture.synthesizePath) return ok({ synthesis: fixture.originalSynthesis })
  if (path === fixture.previewPath) {
    state.previewPosts++
    const payload = {
      synthesis: mutateSynthesis(fixture.originalSynthesis, state.fault),
      grant: grantFor(fixture.audio, state.fault),
    }
    if (state.fault === 'preview-202') return Response.json({ status: 'ok', ...payload }, { status: 202 })
    return ok(payload)
  }
  return undefined
}

function replyPreviewMedia(path: string, init: RequestInit, fixture: PreviewFixture, state: PreviewState) {
  if (path !== media) throw Error(path)
  state.mediaReads++
  state.mediaInit = init
  if (state.fault === 'media-revoked') state.currentVersion = 'v2'
  if (state.fault === 'media-expired') state.clockOffset = 120_000
  if (state.fault === 'media-status') return new Response(null, { status: 302 })
  if (state.fault === 'media-type')
    return new Response(fixture.audioBytes, { headers: { 'Content-Type': 'audio/mpeg' } })
  if (state.fault === 'media-length')
    return new Response(fixture.audioBytes, {
      headers: {
        'Content-Type': fixture.audio.contentType,
        'Content-Length': String(fixture.audio.byteSize + 1),
      },
    })
  if (state.fault === 'media-short')
    return new Response(fixture.audioBytes.subarray(0, fixture.audio.byteSize - 1), {
      headers: { 'Content-Type': fixture.audio.contentType },
    })
  if (state.fault === 'media-digest') {
    const changed = fixture.audioBytes.slice()
    changed[0] = 0
    return new Response(changed, { headers: { 'Content-Type': fixture.audio.contentType } })
  }
  return new Response(fixture.audioBytes, {
    headers: {
      'Content-Type': fixture.audio.contentType,
      'Content-Length': String(fixture.audio.byteSize),
    },
  })
}

export function createPreviewHarness(http: HistoryHttp) {
  const fixture = previewFixture()
  const state: PreviewState = {
    currentVersion: fixture.source.versionId,
    cloneAuthorized: true,
    previewPosts: 0,
    mediaReads: 0,
    mediaInit: undefined,
    fault: '',
    clockOffset: 0,
  }
  const realNow = Date.now
  Date.now = () => realNow() + state.clockOffset
  http.reply = (path, init) =>
    replyPreviewBase(path, fixture, state) ?? replyPreviewMedia(path, init, fixture, state)
  return {
    ...fixture,
    get previewPosts() {
      return state.previewPosts
    },
    get mediaReads() {
      return state.mediaReads
    },
    get mediaInit() {
      return state.mediaInit
    },
    prepareSuccess() {
      http.calls.length = 0
      state.fault = ''
      state.previewPosts = 0
      state.mediaReads = 0
      state.mediaInit = undefined
    },
    prepareReject(candidate: string) {
      state.currentVersion = candidate === 'source-version' ? 'v2' : fixture.source.versionId
      state.cloneAuthorized = candidate !== 'profile-revoked'
      state.fault = candidate
      state.previewPosts = 0
      state.mediaReads = 0
      http.calls.length = 0
      state.clockOffset = 0
    },
    resetReject() {
      state.currentVersion = fixture.source.versionId
      state.cloneAuthorized = true
      state.clockOffset = 0
    },
    restore() {
      Date.now = realNow
    },
  }
}
