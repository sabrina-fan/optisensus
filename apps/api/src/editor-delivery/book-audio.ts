import type { SoundStore } from '../sound-store.js'
import type { SoundRevisionRecord, SoundScope } from '../sound/types.js'
import type { ExportRecord, HandoffRecord } from './types.js'
import { EditorDeliveryError } from './errors.js'

function unavailable(): never {
  throw new EditorDeliveryError('EXPORT_ASSET_MISSING')
}

function assertSource(record: ExportRecord, revision: SoundRevisionRecord) {
  const { editorRevision, planDigest } = revision.snapshot
  if (
    revision.editorRevision !== record.revision ||
    editorRevision !== record.revision ||
    planDigest !== revision.summary.planDigest
  )
    unavailable()
  assertMedia(record, revision)
}

function assertMedia(record: ExportRecord, revision: SoundRevisionRecord) {
  const source = record.snapshot.source
  const { timeline } = revision.snapshot
  if (
    timeline.assetId !== source.asset.assetId ||
    timeline.versionId !== source.asset.versionId ||
    timeline.sha256 !== source.asset.sha256 ||
    timeline.byteSize !== source.asset.byteSize ||
    timeline.width !== source.width ||
    timeline.height !== source.height ||
    timeline.fps !== source.fps ||
    timeline.frameCount !== source.frameCount
  )
    unavailable()
}

export async function bindBookSound(
  store: SoundStore,
  scope: SoundScope,
  record: ExportRecord,
  handoff: HandoffRecord,
) {
  const revisions = await store.listRevisions(scope)
  const selected = revisions.find((row) => row.editorRevision === record.revision)
  if (!selected) return
  assertSource(record, selected)
  if (
    handoff.sourceAsset.versionId !== record.snapshot.source.asset.versionId ||
    handoff.sourceAsset.assetId !== record.snapshot.source.asset.assetId
  )
    unavailable()
  record.snapshot = {
    ...record.snapshot,
    bookSound: { revision: selected.revision, id: selected.id, planDigest: selected.snapshot.planDigest },
  }
}

export async function frozenBookSound(store: SoundStore, scope: SoundScope, record: ExportRecord) {
  const binding = record.snapshot.bookSound
  if (!binding || !Number.isSafeInteger(binding.revision) || binding.revision < 1) unavailable()
  const selected = await store.findRevision(scope, binding.revision)
  if (!selected || selected.id !== binding.id || selected.snapshot.planDigest !== binding.planDigest)
    unavailable()
  assertSource(record, selected)
  return selected
}
