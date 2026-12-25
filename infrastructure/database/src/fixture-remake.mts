type Row = Record<string, unknown>

type RemakeSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const SOURCE_VERSION = 'av-remake-fixture-ic-1'
const PROBE = {
  assetVersionId: 'av-remake-fixture-ic-1',
  sourceObjectVersion: 'av-remake-fixture-ic-1',
  width: 1920,
  height: 1080,
  codedWidth: 1920,
  codedHeight: 1080,
  rotation: 0,
  firstPts: 0,
  durationPts: 90000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90000,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: false,
  videoCodec: 'h264',
  formatName: 'mp4',
}

function thresholdBase(seed: RemakeSeed): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: `project-${seed.label}-ic`,
  }
}

function fixtureSelection(): Row {
  return {
    strategy: 'timestamp',
    point: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
  }
}

function fixtureSelectionJson(): Row {
  return {
    selection: fixtureSelection(),
    requestedSeconds: '0',
    pointSeconds: '0',
    durationSeconds: '1',
    timeBase: { num: 1, den: 90000 },
  }
}

function fixtureTaskRequest(seed: RemakeSeed): Row {
  return {
    contractVersion: '0.2.0',
    intentKey: `remake-frame-fixture-${seed.label}`,
    taskKind: 'remake_frame',
    operation: 'media.frame',
    source: {
      assetId: `asset-${seed.label}-ic`,
      versionId: SOURCE_VERSION,
      sha256: '9'.repeat(64),
      byteSize: 64,
      objectVersion: SOURCE_VERSION,
      authorizationExpiresAt: '2030-01-01T00:00:00.000Z',
    },
    selection: fixtureSelection(),
    output: { format: 'png', sizing: { mode: 'source' } },
    write: { contentType: 'image/png', maxBytes: 33554432 },
    retryPolicy: {
      maxAttempts: 3,
      baseDelayMs: 0,
      maxDelayMs: 0,
      retryOn: ['RATE_LIMITED', 'UNAVAILABLE', 'TIMEOUT'],
    },
    requiresApproval: false,
  }
}

function fixtureReferenceRow(seed: RemakeSeed, referenceId: string): Row {
  return {
    id: referenceId,
    ...thresholdBase(seed),
    assetId: `asset-${seed.label}-ic`,
    sourceVersionId: SOURCE_VERSION,
    sourceObjectVersion: SOURCE_VERSION,
    sha256: '9'.repeat(64),
    byteSize: BigInt(64),
    contentType: 'video/mp4',
    fileName: 'remake-fixture.mp4',
    probeJson: PROBE,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

function fixtureFrameRow(seed: RemakeSeed, referenceId: string): Row {
  return {
    id: `remake-frame-${seed.label}-ic-1`,
    referenceId,
    ...thresholdBase(seed),
    requestKey: `fixture-${seed.label}-1`,
    requestedTime: '0',
    selectionJson: fixtureSelectionJson(),
    requestJson: fixtureTaskRequest(seed),
    status: 'pending',
    taskId: `task-${seed.label}-remake-frame`,
    intentKey: `remake-frame-fixture-${seed.label}`,
    taskStatus: 'queued',
    executionId: null,
    usageId: null,
    resultJson: null,
    errorJson: null,
    createdByUserId: `user-${seed.label}`,
    verifiedAt: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function fixturePlanRow(seed: RemakeSeed, referenceId: string, planId: string): Row {
  return {
    id: planId,
    ...thresholdBase(seed),
    referenceId,
    requestKey: `fixture-plan-${seed.label}-1`,
    requestHash: 'a'.repeat(64),
    name: '合成复刻计划',
    latestVersion: 1,
    analysisStatus: 'ready',
    analysisGeneration: 1,
    activeAnalysisId: null,
    analysisJson: { frames: 30, shots: [], sound: { hasAudio: false }, voiceAudit: null },
    analysisErrorJson: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function fixturePlanVersionRow(seed: RemakeSeed, planId: string): Row {
  return {
    id: `remake-plan-ver-${seed.label}-ic-1`,
    ...thresholdBase(seed),
    planId,
    version: 1,
    name: '合成复刻计划',
    snapshotJson: { format: 'optisensus.remake-plan@1', name: '合成复刻计划', shots: [] },
    snapshotDigest: 'b'.repeat(64),
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

function fixtureRunRow(seed: RemakeSeed, planId: string): Row {
  return {
    id: `remake-run-${seed.label}-ic-1`,
    ...thresholdBase(seed),
    planId,
    version: 1,
    requestKey: `fixture-run-${seed.label}-1`,
    requestHash: 'c'.repeat(64),
    kind: 'preview',
    engine: 'self',
    status: 'queued',
    attempt: 1,
    cancelRequested: false,
    snapshotDigest: 'b'.repeat(64),
    planDigest: 'd'.repeat(64),
    outputVersionId: null,
    outputSha256: null,
    outputBytes: null,
    fileName: null,
    contentType: null,
    manifestJson: { format: 'optisensus.remake-preview@1', version: 1, kind: 'preview' },
    reviewJson: null,
    errorCode: null,
    errorMessage: null,
    startedAt: null,
    completedAt: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function remakeFixtureRows(seed: RemakeSeed): {
  remakeReferences: Row[]
  remakeFrameBases: Row[]
  remakePlans: Row[]
  remakePlanVersions: Row[]
  remakeRuns: Row[]
} {
  const referenceId = `remake-ref-${seed.label}-ic-1`
  const planId = `remake-plan-${seed.label}-ic-1`
  return {
    remakeReferences: [fixtureReferenceRow(seed, referenceId)],
    remakeFrameBases: [fixtureFrameRow(seed, referenceId)],
    remakePlans: [fixturePlanRow(seed, referenceId, planId)],
    remakePlanVersions: [fixturePlanVersionRow(seed, planId)],
    remakeRuns: [fixtureRunRow(seed, planId)],
  }
}
