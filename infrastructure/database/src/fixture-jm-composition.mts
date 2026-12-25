type Row = Record<string, unknown>

type JmSeed = {
  label: string
  workspaceId: string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

function finalSource(seed: JmSeed): Row {
  return {
    index: 0,
    versionId: `jm-seg-version-${seed.label}-1`,
    versionNumber: 1,
    fileName: '合成片段.mp4',
    contentType: 'video/mp4',
    byteSize: 24,
    sha256: '6'.repeat(64),
    durationSeconds: 4,
    width: 720,
    height: 1280,
    fps: 24,
    frameCount: 96,
    hasAudio: true,
  }
}

export function seedFinalComposition(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-final-composition-${seed.label}-1`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    versionNumber: 1,
    sourceSegments: [finalSource(seed)],
    fileName: `即梦成片-jm-task-${seed.label}-v1.mp4`,
    contentType: 'video/mp4',
    byteSize: BigInt(206037),
    sha256: 'b'.repeat(64),
    durationSeconds: 4,
    width: 720,
    height: 1280,
    fps: 24,
    frameCount: 96,
    videoCodec: 'h264',
    pixelFormat: 'yuv420p',
    audioCodec: 'aac',
    audioChannels: 1,
    audioSampleRate: 44100,
    platformVersionId: `av-${seed.label}-jm-final-1`,
    holderId: `jm-final:jm-final-composition-${seed.label}-1`,
    assetId: `ast-fixture-${seed.label}`,
    assetLinkId: `alv-fixture-${seed.label}`,
    assetName: `即梦成片 ${seed.label} v1`,
    archiveId: `arc-fixture-${seed.label}`,
    archiveItemId: `dit-fixture-${seed.label}`,
    archiveKey: `jm-final-jm-final-composition-${seed.label}-1`,
    archiveDate: '2026-12-25',
    archiveManifestSha256: 'c'.repeat(64),
    licenseProvider: 'jimeng',
    licenseAuthorized: true,
    watermarkErase: false,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}
