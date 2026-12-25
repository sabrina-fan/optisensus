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

function editingAssetOf(seed: EditingSeed): Row {
  return {
    ...SOURCE_ASSET,
    assetId: `asset-${seed.label}-cy`,
    versionId: `av-${seed.label}-cy-1`,
  }
}

function handoffRow(seed: EditingSeed): Row {
  const asset = editingAssetOf(seed)
  const userId = `user-${seed.label}`
  return {
    id: `project-handoff-${seed.label}-cy-1`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    sourceKind: 'auto-edit',
    sourceId: `auto-edit-${seed.label}-cy`,
    sourceVersion: 1,
    sourceTitle: '合成自动剪辑任务',
    sourceProjectId: `project-${seed.label}-cy`,
    sourceAssetId: asset.assetId,
    sourceVersionId: asset.versionId,
    sourceFileName: asset.fileName,
    sourceAssetJson: asset,
    targetProjectId: `project-${seed.label}-cy-handoff`,
    targetProjectName: '合成自动剪辑交接工程',
    metadataJson: { module: 'auto-edit' },
    createdByUserId: userId,
    createdAt: CREATED_AT,
  }
}

function exportRow(seed: EditingSeed): Row {
  const userId = `user-${seed.label}`
  const snapshot = editingSnapshot(seed)
  return {
    id: `project-export-${seed.label}-cy-1`,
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

function exportItemRows(seed: EditingSeed): Row[] {
  const exportId = `project-export-${seed.label}-cy-1`
  const base = {
    exportId,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
    status: 'ready',
    byteSize: BigInt(128),
    sha256: '7'.repeat(64),
    errorCode: null,
    errorMessage: null,
    attemptCount: 1,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }
  return [
    {
      ...base,
      id: `project-export-${seed.label}-cy-1-video`,
      kind: 'video',
      fileName: 'export-video.mp4',
      contentType: 'video/mp4',
      platformVersionId: `av-export-${seed.label}-cy-video`,
    },
    {
      ...base,
      id: `project-export-${seed.label}-cy-1-subtitle`,
      kind: 'subtitle',
      fileName: 'export-subtitles.srt',
      contentType: 'application/x-subrip',
      platformVersionId: `av-export-${seed.label}-cy-subtitle`,
    },
    {
      ...base,
      id: `project-export-${seed.label}-cy-1-project`,
      kind: 'project',
      fileName: 'export-project.zip',
      contentType: 'application/zip',
      platformVersionId: `av-export-${seed.label}-cy-project`,
    },
  ]
}

function pauseTrimAnalysisRow(seed: EditingSeed): Row {
  const asset = editingAssetOf(seed)
  const userId = `user-${seed.label}`
  return {
    id: `project-pause-trim-${seed.label}-cy-1`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
    sourceAssetId: asset.assetId,
    sourceVersionId: asset.versionId,
    sourceDurationMs: 2000,
    speechAnalysisId: `spa-${seed.label}-cy`,
    optionsJson: { noiseDb: -45, minDurationMs: 620 },
    evidenceJson: {
      schemaVersion: '1.0',
      timeBase: 'milliseconds',
      audio: {
        original: { formatName: 'wav', sampleRate: 44100, channels: 2, durationMs: 2000 },
        normalized: { sampleRate: 16000, channels: 1, durationMs: 2000 },
      },
      silence: { noiseDb: -45, minDurationMs: 620, intervals: [], totalMs: 0 },
      voice: { source: 'model', intervals: [{ beginMs: 0, endMs: 500 }], totalMs: 500 },
      localVoice: { intervals: [{ beginMs: 0, endMs: 500 }], totalMs: 500 },
      voiceComparison: { overlapMs: 500, cloudVoiceMs: 500, localVoiceMs: 500, consistent: true },
      review: { required: false, reasons: [] },
    },
    cutPointsJson: [],
    createdByUserId: userId,
    createdAt: CREATED_AT,
  }
}

export function editingFixtureRows(seed: EditingSeed): {
  projectEditingRevisions: Row[]
  projectPauseTrimAnalyses: Row[]
  projectHandoffs: Row[]
  projectExports: Row[]
  projectExportItems: Row[]
} {
  return {
    projectEditingRevisions: [editingRevisionRow(seed)],
    projectPauseTrimAnalyses: [pauseTrimAnalysisRow(seed)],
    projectHandoffs: [handoffRow(seed)],
    projectExports: [exportRow(seed)],
    projectExportItems: exportItemRows(seed),
  }
}
