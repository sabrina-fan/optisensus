type Row = Record<string, unknown>

type RemakeSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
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

export function remakeFixtureRows(seed: RemakeSeed): {
  remakeReferences: Row[]
  remakeFrameBases: Row[]
} {
  const referenceId = `remake-ref-${seed.label}-ic-1`
  return {
    remakeReferences: [
      {
        id: referenceId,
        ...thresholdBase(seed),
        assetId: `asset-${seed.label}-ic`,
        sourceVersionId: 'av-remake-fixture-ic-1',
        sourceObjectVersion: 'av-remake-fixture-ic-1',
        sha256: '9'.repeat(64),
        byteSize: BigInt(64),
        contentType: 'video/mp4',
        fileName: 'remake-fixture.mp4',
        probeJson: PROBE,
        createdByUserId: `user-${seed.label}`,
        createdAt: CREATED_AT,
      },
    ],
    remakeFrameBases: [
      {
        id: `remake-frame-${seed.label}-ic-1`,
        referenceId,
        ...thresholdBase(seed),
        requestKey: `fixture-${seed.label}-1`,
        requestedTime: '0',
        selectionJson: {
          selection: {
            strategy: 'timestamp',
            point: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
          },
          requestedSeconds: '0',
          pointSeconds: '0',
          durationSeconds: '1',
          timeBase: { num: 1, den: 90000 },
        },
        requestJson: {
          contractVersion: '0.2.0',
          intentKey: `remake-frame-fixture-${seed.label}`,
          taskKind: 'remake_frame',
          operation: 'media.frame',
          source: {
            assetId: `asset-${seed.label}-ic`,
            versionId: 'av-remake-fixture-ic-1',
            sha256: '9'.repeat(64),
            byteSize: 64,
            objectVersion: 'av-remake-fixture-ic-1',
            authorizationExpiresAt: '2030-01-01T00:00:00.000Z',
          },
          selection: {
            strategy: 'timestamp',
            point: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
          },
          output: { format: 'png', sizing: { mode: 'source' } },
          write: { contentType: 'image/png', maxBytes: 33554432 },
          retryPolicy: {
            maxAttempts: 3,
            baseDelayMs: 0,
            maxDelayMs: 0,
            retryOn: ['RATE_LIMITED', 'UNAVAILABLE', 'TIMEOUT'],
          },
          requiresApproval: false,
        },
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
      },
    ],
  }
}
