type Row = Record<string, unknown>

type DepthSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const DEADLINE_AT = '2030-01-01T00:00:00.000Z'
const ARTIFACT_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46])

function fixtureJobRow(seed: DepthSeed): Row {
  return {
    id: `depth-job-${seed.label}-ic-1`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: `project-${seed.label}-ic`,
    trigger: 'canvas',
    sourceAssetId: `asset-${seed.label}-ic`,
    sourceVersionId: `av-${seed.label}-ic-1`,
    sourceSha256: 'a'.repeat(64),
    sourceMediaType: 'video/mp4',
    canvasId: `canvas-${seed.label}-ic`,
    sourceNodeId: 'video-node-1',
    canvasBaseVersion: 1,
    referenceId: null,
    idempotencyKey: `depth-fixture-${seed.label}`,
    requestHash: 'b'.repeat(64),
    requestJson: { idempotencyKey: `depth-fixture-${seed.label}` },
    status: 'pending',
    purpose: 'vision.depth',
    profileKey: 'depth-default',
    parametersJson: {},
    frameCount: 2,
    frameIntervalMs: 100,
    segmentFrameLimit: 1000,
    segmentOverlapFrames: 0,
    includeMotionTrack: true,
    cameraMotionJson: [],
    invocationsJson: [],
    resultJson: null,
    errorJson: null,
    writebackJson: null,
    createdByUserId: `user-${seed.label}`,
    deadlineAt: DEADLINE_AT,
    submittedAt: null,
    completedAt: null,
    cancelRequestedAt: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function fixtureArtifactRow(seed: DepthSeed, jobId: string): Row {
  return {
    id: `depth-artifact-${seed.label}-ic-1`,
    jobId,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    projectId: `project-${seed.label}-ic`,
    kind: 'depth_video',
    contentType: 'video/x-msvideo',
    bytes: ARTIFACT_BYTES.length,
    sha256: 'c'.repeat(64),
    frameCount: 2,
    frameIntervalMs: 100,
    width: 2,
    height: 2,
    data: ARTIFACT_BYTES,
    createdAt: CREATED_AT,
  }
}

export function depthFixtureRows(seed: DepthSeed): {
  depthJobs: Row[]
  depthArtifacts: Row[]
} {
  const jobId = `depth-job-${seed.label}-ic-1`
  return {
    depthJobs: [fixtureJobRow(seed)],
    depthArtifacts: [fixtureArtifactRow(seed, jobId)],
  }
}
