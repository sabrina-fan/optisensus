import { isDeepStrictEqual } from 'node:util'
import type { EditorDatabaseService } from './editor-database.service.js'
import { accessibleVersion } from './editor-delivery/asset-access.js'
import { renderProjectVideo } from './editor-delivery/render.js'
import { buildSubtitleSrt } from './editor-delivery/srt.js'
import { EditorError } from './editor/errors.js'
import { pauseTrimStateOf } from './editor/pause-state.js'
import { offPauseTrim, outputTimelineOf } from './editor/pause-timeline.js'
import { editorAssetKey } from './editor/timeline.js'
import type { EditorSnapshot, EditorScope } from './editor/types.js'
import { digestOf } from './edit-approval/digest.js'
import { EditApprovalError } from './edit-approval/errors.js'
import type { EditorSelection, EditTimeline, OriginalBinding, SampleRange } from './edit-approval/types.js'
import type { AssetStore } from './asset-store.js'
import { sha256Hex } from './animation/verify.js'

export type EditorAccess = { scope: EditorScope; assets: AssetStore; editor: EditorDatabaseService }
type Media = Pick<OriginalBinding, 'assetId' | 'versionId' | 'sha256' | 'byteSize'>

function mismatch(): never {
  throw new EditApprovalError('EDIT_EDITOR_REVISION_MISMATCH', '工程修订不存在或与原片不一致，请重新选择')
}

function checkSource(snapshot: EditorSnapshot, media: Media) {
  const { asset } = snapshot.source
  const { audio } = snapshot
  if (
    asset.assetId !== media.assetId ||
    asset.versionId !== media.versionId ||
    asset.sha256 !== media.sha256 ||
    asset.byteSize !== media.byteSize
  )
    mismatch()
  if (
    !audio.preserved ||
    audio.source !== 'original' ||
    audio.assetId !== media.assetId ||
    audio.versionId !== media.versionId
  )
    mismatch()
}

function checkSupported(snapshot: EditorSnapshot) {
  if (snapshot.replacements.length || 'bookSound' in snapshot)
    throw new EditApprovalError(
      'EDIT_ORIGINAL_INVALID',
      '工程版暂不支持替换素材或配音混合，请选择仅含停顿剪辑的修订',
    )
}

async function selectedSnapshot(access: EditorAccess, media: Media, revision: number) {
  const { assets, scope } = access
  const store = await access.editor.store()
  const record = await store.findRevision(scope, revision)
  if (!record || !(await accessibleVersion(assets, scope, media))) mismatch()
  const { snapshot } = record
  checkSource(snapshot, media)
  checkSupported(snapshot)
  const trim = snapshot.pauseTrim
  if (!trim?.enabled || !trim.analysisId || !trim.cuts.length) {
    throw new EditApprovalError('EDIT_ORIGINAL_INVALID', '请选择已确认停顿剪辑点的工程修订')
  }
  const analysis = await store.findPauseTrimAnalysis(scope, trim.analysisId)
  try {
    const rebuilt = pauseTrimStateOf({
      snapshot,
      analysis,
      request: { enabled: true, analysisId: trim.analysisId, confirmedCutPointIds: trim.appliedCutIds },
    })
    if (!isDeepStrictEqual(trim, rebuilt)) mismatch()
  } catch (error) {
    if (!(error instanceof EditorError)) throw error
    mismatch()
  }
  return snapshot
}

async function selectEditor(access: EditorAccess, media: Media, editorRevision: number) {
  const snapshot = await selectedSnapshot(access, media, editorRevision)
  const { width, height, fps, frameCount } = snapshot.source
  const { outputFrameCount, removedFrames, cuts } = outputTimelineOf(snapshot)
  const selection: EditorSelection = {
    version: 2,
    editorRevision,
    editorDigest: digestOf(snapshot),
    subtitleDigest: sha256Hex(buildSubtitleSrt(snapshot)),
    removedFrames,
    cutPointIds: cuts.map((c) => c.id),
  }
  const timeline: EditTimeline = {
    width,
    height,
    fps,
    frames: outputFrameCount,
    durationSeconds: outputFrameCount / fps,
  }
  const sourceTimeline = { width, height, fps, frames: frameCount, durationSeconds: frameCount / fps }
  return { selection, snapshot, timeline, sourceTimeline }
}

export async function editorBinding(
  access: EditorAccess,
  media: Media,
  editorRevision: number,
  source: EditTimeline,
) {
  const { sourceTimeline, selection, timeline } = await selectEditor(access, media, editorRevision)
  if (!isDeepStrictEqual(sourceTimeline, source)) mismatch()
  return { ...selection, timeline }
}

function sectionSrt(snapshot: EditorSnapshot, range: SampleRange) {
  const { mapFrame } = outputTimelineOf(snapshot)
  const subtitles = snapshot.subtitles.flatMap((cue) => {
    const fromFrame = Math.max(mapFrame(cue.fromFrame), range.startFrame) - range.startFrame
    const toFrame = Math.min(mapFrame(cue.toFrame), range.endFrame) - range.startFrame
    return toFrame > fromFrame ? [{ ...cue, fromFrame, toFrame }] : []
  })
  return buildSubtitleSrt({ ...snapshot, pauseTrim: offPauseTrim(), subtitles }).toString('utf8')
}

export async function renderEditor(
  access: EditorAccess,
  binding: OriginalBinding & EditorSelection,
  bytes: Buffer,
) {
  const { snapshot, selection, timeline } = await selectEditor(access, binding, binding.editorRevision)
  if (
    binding.editorDigest !== selection.editorDigest ||
    binding.subtitleDigest !== selection.subtitleDigest ||
    binding.removedFrames !== selection.removedFrames ||
    !isDeepStrictEqual(binding.cutPointIds, selection.cutPointIds) ||
    !isDeepStrictEqual(binding.timeline, timeline)
  )
    mismatch()
  const key = editorAssetKey(binding.assetId, binding.versionId)
  const source = await renderProjectVideo({ snapshot, assets: new Map([[key, bytes]]) })
  return {
    source,
    sampleSrt: sectionSrt(snapshot, binding.sampleRange),
    finalSrt: buildSubtitleSrt(snapshot).toString('utf8'),
  }
}
