import { createHash } from 'node:crypto'
import { runAdapter } from '../adapter.mts'
import {
  buildInitialSnapshot,
  buildRevisionSnapshot,
  editorAssetKey,
} from '../../../apps/api/src/editor/timeline.ts'
import type { EditorSnapshot, SubtitleInput } from '../../../apps/api/src/editor/types.ts'
import { buildSubtitleSrt } from '../../../apps/api/src/editor-delivery/srt.ts'
import { buildProjectPackage } from '../../../apps/api/src/editor-delivery/package.ts'
import { readProjectZip } from '../../../apps/api/src/editor-delivery/zip.ts'
import { EditorDeliveryError } from '../../../apps/api/src/editor-delivery/errors.ts'
import type {
  HandoffSourceKind,
  ProjectPackageSnapshot,
} from '../../../apps/api/src/editor-delivery/types.ts'

const { loadSnapshotAssets } = await import('../../../apps/api/src/editor-delivery/export-run.ts')

type Package = { kind: HandoffSourceKind; fileName: string; media: string; edit: string }
type Input = { subtitles: SubtitleInput[] } & (Package | { missing: true } | { kind?: never })
type Manifest = {
  editable: boolean
  sourceTask: { kind: HandoffSourceKind }
  snapshot: ProjectPackageSnapshot
  assets: { relativePath: string }[]
}

async function missingSource(snapshot: EditorSnapshot) {
  let downloads = 0
  const deps = {
    scope: { workspaceId: 'qa', projectId: 'qa', ownerNamespace: 'qa' },
    caller: { actorId: 'qa', ownerNamespace: 'qa' },
    assets: { assetById: () => null },
    platform: {
      downloadBytes: () => {
        downloads++
        throw new Error('素材不可读仍尝试下载')
      },
    },
  }
  try {
    await loadSnapshotAssets(deps as unknown as Parameters<typeof loadSnapshotAssets>[0], snapshot)
    return { downloads }
  } catch (error) {
    if (error instanceof EditorDeliveryError && error.code === 'EXPORT_ASSET_MISSING')
      return { error: error.code, downloads }
    throw error
  }
}

function inspectPackage(input: Package, snapshot: EditorSnapshot, bytes: Buffer) {
  const { assetId, versionId } = snapshot.source.asset
  const zip = buildProjectPackage({
    snapshot,
    assets: new Map([[editorAssetKey(assetId, versionId), bytes]]),
    metadata: {
      exportId: 'demo',
      revision: 1,
      exportedAt: '2026-01-01T00:00:00Z',
      sourceTask: { kind: input.kind, id: 'demo', version: 1, title: '样片' },
    },
  })
  const files = readProjectZip(zip)
  const manifest = JSON.parse(files.get('project/project.json')!.toString()) as Manifest
  const { source, audio } = manifest.snapshot
  const revised = buildRevisionSnapshot(
    manifest.snapshot,
    { replacements: [], subtitles: [{ fromFrame: 0, toFrame: 60, text: input.edit }] },
    new Map(),
  )
  return {
    kind: manifest.sourceTask.kind,
    editable: manifest.editable,
    files: [...files.keys()].sort(),
    source: source.asset.fileName,
    displayName: source.asset.name,
    audio: audio.fileName,
    linkedBytes: [...manifest.assets, source.asset, audio].map((ref) =>
      files.get('project/' + ref.relativePath)!.toString(),
    ),
    captions: files.get('project/captions.srt')!.toString(),
    revised: buildSubtitleSrt(revised).toString(),
  }
}

await runAdapter((input: Input) => {
  const bytes = Buffer.from('media' in input ? input.media : 'demo')
  const fileName = 'fileName' in input ? input.fileName : 'demo.mp4'
  const snapshot = buildInitialSnapshot(
    { width: 320, height: 568, fps: 30, frameCount: 'kind' in input ? 60 : 1830, subtitles: input.subtitles },
    {
      kind: 'video',
      assetId: 'asset',
      versionId: 'v1',
      name: fileName,
      fileName,
      contentType: 'video/mp4',
      byteSize: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
  )
  if ('missing' in input) return missingSource(snapshot)
  if (input.kind !== undefined) return inspectPackage(input, snapshot, bytes)
  return buildSubtitleSrt(snapshot).toString()
})
