type Row = Record<string, unknown>

type JmSeed = {
  label: string
  workspaceId: string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

export function seedSegmentUpload(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-seg-upload-${seed.label}`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    segmentIndex: 0,
    fileName: '合成片段.mp4',
    contentType: 'video/mp4',
    byteSize: BigInt(24),
    status: 'registered',
    versionId: `jm-seg-version-${seed.label}-1`,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function seedSegmentVersion(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-seg-version-${seed.label}-1`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    segmentIndex: 0,
    versionNumber: 1,
    fileName: '合成片段.mp4',
    contentType: 'video/mp4',
    byteSize: BigInt(24),
    sha256: '6'.repeat(64),
    platformVersionId: `av-${seed.label}-jm-seg-1`,
    holderId: `jm-segment:jm-task-${seed.label}:0:av-${seed.label}-jm-seg-1`,
    uploadId: `jm-seg-upload-${seed.label}`,
    isActive: true,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function seedSegmentReview(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-seg-review-${seed.label}-1`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    segmentIndex: 0,
    versionId: `jm-seg-version-${seed.label}-1`,
    status: 'passed',
    reviewTrigger: 'manual',
    profileKey: 'speech-transcribe-seed',
    modelParameters: { language: 'zh' },
    analysisProfileKey: 'speech-analyze-seed',
    analysisParameters: {},
    platformTranscriptionId: `spc-seed-${seed.label}`,
    platformAnalysisId: `spa-seed-${seed.label}`,
    checkJson: { status: 'passed', assessment_version: 3 },
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    completedAt: UPDATED_AT,
  }
}

export function seedSegmentConfirmation(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-seg-confirm-${seed.label}-1`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    segmentIndex: 0,
    versionId: `jm-seg-version-${seed.label}-1`,
    confirmedByUserId: `user-${seed.label}`,
    confirmedAt: new Date(CREATED_AT),
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}
