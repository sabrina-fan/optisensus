type Row = Record<string, unknown>

type EditingSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const SOURCE_ASSET = {
  assetId: 'placeholder',
  versionId: 'placeholder',
  name: '合成源视频',
  kind: 'video',
  contentType: 'video/mp4',
  fileName: 'source.mp4',
  sha256: '1'.repeat(64),
  byteSize: 1024,
}

function editingSnapshot(seed: EditingSeed): Row {
  const asset = { ...SOURCE_ASSET, assetId: `asset-${seed.label}-cy`, versionId: `av-${seed.label}-cy-1` }
  return {
    formatVersion: 1,
    source: {
      nodeId: 'video-main',
      asset,
      width: 1080,
      height: 1920,
      fps: 30,
      frameCount: 60,
    },
    audio: {
      trackId: 'audio-original',
      source: 'original',
      assetId: asset.assetId,
      versionId: asset.versionId,
      fileName: asset.fileName,
      preserved: true,
    },
    replacements: [],
    subtitles: [],
  }
}

function editingSummary(snapshot: Row, userId: string): Row {
  return {
    revision: 0,
    kind: 'initial',
    description: '初版时间线 · 保留原音轨',
    createdAt: CREATED_AT,
    createdByUserId: userId,
    durationSeconds: 2,
    width: 1080,
    height: 1920,
    fps: 30,
    frameCount: 60,
    source: { assetId: 'asset', versionId: 'version', name: '合成源视频', kind: 'video' },
    audio: snapshot.audio,
    replacementCount: 0,
    replacements: [],
    subtitleCount: 0,
    subtitles: [],
  }
}

function editingRevisionRow(seed: EditingSeed): Row {
  const userId = `user-${seed.label}`
  const snapshot = editingSnapshot(seed)
  return {
    id: `project-editing-${seed.label}-cy-0`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
    revision: 0,
    snapshotJson: snapshot,
    summaryJson: editingSummary(snapshot, userId),
    createdByUserId: userId,
    createdAt: CREATED_AT,
  }
}

export function editingFixtureRows(seed: EditingSeed): { projectEditingRevisions: Row[] } {
  return { projectEditingRevisions: [editingRevisionRow(seed)] }
}
