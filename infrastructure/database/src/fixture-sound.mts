type Row = Record<string, unknown>

type SoundSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const DIGEST = '7'.repeat(64)

function timelineOf(seed: SoundSeed): Row {
  return {
    assetId: `asset-${seed.label}-cy`,
    versionId: `av-${seed.label}-cy-1`,
    name: '合成源视频',
    fileName: 'source.mp4',
    sha256: '1'.repeat(64),
    byteSize: 1024,
    width: 1080,
    height: 1920,
    fps: 30,
    frameCount: 60,
    durationSeconds: 2,
  }
}

function snapshotRowJson(seed: SoundSeed): Row {
  return {
    formatVersion: 1,
    editorRevision: 0,
    timeline: timelineOf(seed),
    profile: 'natural',
    mutedShots: [],
    shots: [
      { index: 0, fromFrame: 0, toFrame: 30, startSeconds: 0, endSeconds: 1, muted: false },
      { index: 1, fromFrame: 30, toFrame: 60, startSeconds: 1, endSeconds: 2, muted: false },
    ],
    actions: [],
    cues: [],
    music: {
      spec: {
        formatVersion: 1,
        id: 'studio-calm',
        version: 1,
        title: '静光',
        bpm: 96,
        beatsPerBar: 4,
        beatsPerChord: 2,
        key: 'C',
        scale: 'major',
        progression: [0, 5, 3, 4],
        seed: 20261224,
        sampleRate: 48000,
        channels: 2,
      },
      frames: 60,
      fps: 30,
      sampleRate: 48000,
      samples: 96000,
      durationSeconds: 2,
      bars: 1,
      baseGain: 0.14,
      duckGain: 0.06,
      targetRmsDb: -26,
    },
    catalog: [],
    externalSounds: [],
    planDigest: DIGEST,
  }
}

function summaryRowJson(seed: SoundSeed): Row {
  const userId = `user-${seed.label}`
  return {
    revision: 0,
    editorRevision: 0,
    profile: 'natural',
    profileLabel: '自动',
    description: '音效方案 · 自动模式 · 保留完整口播',
    createdAt: CREATED_AT,
    createdByUserId: userId,
    planDigest: DIGEST,
    mutedShots: [],
    actionCount: 0,
    activeCueCount: 0,
    externalCount: 0,
    durationSeconds: 2,
    frameCount: 60,
    fps: 30,
    sources: [],
    music: {
      id: 'studio-calm',
      version: 1,
      title: '静光',
      bpm: 96,
      key: 'C',
      samples: 96000,
      frames: 60,
      fps: 30,
      durationSeconds: 2,
    },
  }
}

function revisionRow(seed: SoundSeed): Row {
  const userId = `user-${seed.label}`
  return {
    id: `project-sound-${seed.label}-cy-0`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
    revision: 0,
    editorRevision: 0,
    planDigest: DIGEST,
    snapshotJson: snapshotRowJson(seed),
    summaryJson: summaryRowJson(seed),
    createdByUserId: userId,
    createdAt: CREATED_AT,
  }
}

function exportMixJson(): Row {
  return {
    sampleRate: 48000,
    channels: 2,
    voiceSamples: 96000,
    voice: { present: true, rmsDb: -12, peakDb: -6, samples: 96000 },
    music: { present: true, rmsDb: -30, peakDb: -24, samples: 96000 },
    foley: { present: false, rmsDb: -120, peakDb: -120, samples: 96000 },
    bed: { present: true, rmsDb: -30, peakDb: -24, samples: 96000 },
    mix: { present: true, rmsDb: -11, peakDb: -5, samples: 96000 },
    voiceToBedDb: 18,
    voicePreserved: true,
    voicePaddedSamples: 0,
    limitedSamples: 0,
    cues: [],
    shots: [],
  }
}

function exportOutputJson(): Row {
  return {
    formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
    durationSeconds: 2,
    sizeBytes: 128,
    video: {
      codec: 'h264',
      width: 1080,
      height: 1920,
      fps: 30,
      frameCount: 60,
      pixelFormat: 'yuv420p',
      durationSeconds: 2,
    },
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, durationSeconds: 2 },
  }
}

function exportResultJson(seed: SoundSeed): Row {
  return {
    formatVersion: 1,
    editorRevision: 0,
    planDigest: DIGEST,
    profile: 'natural',
    timeline: timelineOf(seed),
    shots: [],
    music: {
      specId: 'studio-calm',
      version: 1,
      title: '静光',
      bpm: 96,
      key: 'C',
      frames: 60,
      fps: 30,
      samples: 96000,
      durationSeconds: 2,
    },
    mix: exportMixJson(),
    output: exportOutputJson(),
    frames: { count: 60, timestampsDigest: '9'.repeat(64), pixelsDigest: 'a'.repeat(64) },
    verification: {
      ok: true,
      failures: [],
      checks: { voicePreserved: true, musicSamples: true, licensesApproved: true },
    },
  }
}

function exportRow(seed: SoundSeed): Row {
  const userId = `user-${seed.label}`
  return {
    id: `project-sound-${seed.label}-cy-export-0`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
    revisionId: `project-sound-${seed.label}-cy-0`,
    revision: 0,
    editorRevision: 0,
    planDigest: DIGEST,
    outputVersionId: `av-sound-${seed.label}-cy-export`,
    outputSha256: '8'.repeat(64),
    outputBytes: BigInt(128),
    fileName: 'sound-mix.mp4',
    resultJson: exportResultJson(seed),
    createdByUserId: userId,
    createdAt: CREATED_AT,
  }
}

export function soundFixtureRows(seed: SoundSeed): {
  projectSoundRevisions: Row[]
  projectSoundExports: Row[]
} {
  return {
    projectSoundRevisions: [revisionRow(seed)],
    projectSoundExports: [exportRow(seed)],
  }
}
