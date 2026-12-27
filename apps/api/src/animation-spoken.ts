import type { AnimationContextService } from './animation-context.service.js'
import { animationScopeOf, type AnimationHttpScope, type AnimationRoute } from './animation-http-support.js'
import type { AnimationPlatformService } from './animation-platform.service.js'
import { AnimationError } from './animation/errors.js'
import { exactRecord, identifierOf, integerOf, recordOf } from './animation/values.js'
import { originalBytes, type OriginalAccess } from './edit-approval-original.js'
import { probeOriginal, withOriginal } from './edit-approval-original-media.js'
import type { EditorDatabaseService } from './editor-database.service.js'
import type { EditorPauseTrimService } from './editor-pause-trim.service.js'
import type { EditorSnapshot } from './editor/types.js'
import { RENDER_LIMITS } from './render/recipe.js'
import type { ScriptPairingDatabaseService } from './script-pairing-database.service.js'
import { resolvePairing } from './script-pairing/matching.js'
import type { ScriptDraftRecord, ScriptPairingVideoRecord } from './script-pairing/types.js'

type Dependencies = SpokenServices & {
  context: AnimationContextService
  platform: AnimationPlatformService
}

export type SpokenServices = {
  editor: EditorDatabaseService
  pairing: ScriptPairingDatabaseService
  pauses: EditorPauseTrimService
}

function parseRequest(body: unknown) {
  const value = exactRecord(body, ['videoId', 'draftRevision', 'expectedRevision', 'trim'])
  const videoId = identifierOf(value?.videoId)
  const draftRevision = integerOf(value?.draftRevision, 0, Number.MAX_SAFE_INTEGER)
  const expectedRevision = integerOf(value?.expectedRevision, 0, Number.MAX_SAFE_INTEGER)
  if (
    !videoId ||
    draftRevision === undefined ||
    expectedRevision === undefined ||
    typeof value?.trim !== 'boolean'
  )
    throw new AnimationError('ANIMATION_INVALID_INPUT', '请指定无稿原片、底稿版本、工程修订和长气口开关。')
  return { videoId, draftRevision, expectedRevision, trim: value.trim }
}

type Request = ReturnType<typeof parseRequest>

function conflict(): never {
  throw new AnimationError('ANIMATION_SPOKEN_CONFLICT', '请使用当前无稿底稿和同一原片的未剪时间线。')
}

function unavailable(): never {
  throw new AnimationError('ANIMATION_ASSET_UNAVAILABLE', '原片不可用或项目引用已失效。')
}

async function loadSource(deps: Dependencies, scope: AnimationHttpScope, input: Request) {
  const key = animationScopeOf(scope)
  const store = await deps.pairing.store()
  const editor = await deps.editor.store()
  const [videos, scripts, draft, current] = await Promise.all([
    store.listVideos(key),
    store.listDocuments(key),
    store.findDraftByVideo(key, input.videoId),
    editor.findCurrent(key),
  ])
  const video = videos.find((v) => v.id === input.videoId)
  if (!video) unavailable()
  const pairing = resolvePairing(video, scripts, videos)
  if (video.manuscriptText || !['missing', 'none'].includes(pairing.status)) conflict()
  if (!current || current.revision !== input.expectedRevision) conflict()
  checkMedia(video)
  checkSource(current.snapshot, video)
  return { source: current.snapshot.source, sentences: draftSentences(draft, input.draftRevision) }
}

function draftSentences(draft: ScriptDraftRecord | null, revision: number) {
  if (!draft?.original || draft.status !== 'ready' || draft.revision !== revision || !draft.transcriptionId)
    conflict()
  const corrected = new Map(draft.corrected?.sentences.map((s) => [s.index, s.text]))
  return draft.original.sentences.map(({ index, text, beginMs, endMs, reviewRequired }) => ({
    index,
    text: corrected.get(index) ?? text,
    beginMs,
    endMs,
    reviewRequired,
  }))
}

function checkSource(snapshot: EditorSnapshot, video: ScriptPairingVideoRecord) {
  const { asset } = snapshot.source
  if (
    asset.assetId !== video.assetId ||
    asset.versionId !== video.versionId ||
    asset.sha256 !== video.sha256 ||
    asset.byteSize !== video.byteSize
  )
    conflict()
  if (
    snapshot.pauseTrim?.cuts.length ||
    !snapshot.audio.preserved ||
    snapshot.audio.versionId !== video.versionId
  )
    conflict()
}

function checkMedia(video: ScriptPairingVideoRecord) {
  if (
    video.contentType !== 'video/mp4' ||
    video.byteSize <= 0 ||
    video.byteSize > RENDER_LIMITS.maxVideoBytes
  )
    unavailable()
}

async function activeReference(access: OriginalAccess, asset: EditorSnapshot['source']['asset']) {
  const { projectId, workspaceId, ownerNamespace } = access.scope
  const ref = await access.assets.referenceFor(projectId, asset.assetId, workspaceId, ownerNamespace)
  if (ref?.state !== 'active' || ref.platformVersionId !== asset.versionId) unavailable()
  const local = await access.assets.assetById(asset.assetId, workspaceId, ownerNamespace)
  if (local?.status !== 'active') unavailable()
  return ref.id
}

async function originalTimeline(access: OriginalAccess, source: EditorSnapshot['source']) {
  const { asset } = source
  const referenceId = await activeReference(access, asset)
  const bytes = await originalBytes(access, { ...asset, referenceId }).catch(unavailable)
  const timeline = await withOriginal(bytes, probeOriginal).catch(() => {
    throw new AnimationError('ANIMATION_TIMELINE_INVALID', '无法核实原片的画面时间轴和原声音轨。')
  })
  if (
    timeline.frames !== source.frameCount ||
    timeline.fps !== source.fps ||
    timeline.width !== source.width ||
    timeline.height !== source.height
  )
    conflict()
  return { timeline, referenceId }
}

export function prepareSpoken(deps: Dependencies, route: AnimationRoute, body: unknown) {
  const action = 'prepare_spoken_animation'
  return deps.context.run(route, action, true, async (scope) => {
    const started = Date.now()
    const input = parseRequest(body)
    const { source } = await loadSource(deps, scope, input)
    const access = { scope, assets: await deps.context.assetStore(), platform: deps.platform }
    const { timeline, referenceId } = await originalTimeline(access, source)
    // 分析单与工程剪辑共用。准备阶段不保存修订，也不提交新的转写单。
    let analysis: unknown = null
    if (input.trim) {
      const result = await deps.pauses.createAnalysis(route, {})
      if (result.status !== 201) return result
      analysis = recordOf(result.body)?.analysis
      const view = recordOf(analysis)
      if (view?.sourceAssetId !== source.asset.assetId || view.sourceVersionId !== source.asset.versionId)
        conflict()
    }
    const { sentences } = await loadSource(deps, scope, input)
    if ((await activeReference(access, source.asset)) !== referenceId) unavailable()
    const { videoId, draftRevision, expectedRevision: revision, trim } = input
    await deps.context.audit(scope, action, {
      resourceType: 'script_pairing_video',
      resourceId: videoId,
      resultSummary: { draftRevision, revision, trim },
      durationMs: Date.now() - started,
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        spoken: { videoId, draftRevision, revision, trim, timeline, sentences },
        analysis,
      },
    }
  })
}
