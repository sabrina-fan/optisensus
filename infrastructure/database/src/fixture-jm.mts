import { seedTourOperation, seedTourRouteVersion } from './fixture-jm-tour.mts'
import { seedFinalComposition } from './fixture-jm-composition.mts'
import { seedTaskDeletion } from './fixture-jm-recycle.mts'

type Row = Record<string, unknown>

type JmSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

function seedLibrary(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-library-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    name: '合成人物与音色',
    purpose: 'narration',
    authorization: {
      allowedProjects: 'all',
      externalTransmission: true,
      validUntil: '2030-01-01T00:00:00.000Z',
    },
    assetRevision: 1,
    status: 'active',
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    deletedAt: null,
    deletedByUserId: null,
  }
}

function seedLibraryAsset(seed: JmSeed, ownerNamespace: string, role: 'person' | 'voice'): Row {
  const person = role === 'person'
  return {
    id: `jm-library-asset-${seed.label}-${role}`,
    libraryId: `jm-library-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    role,
    fileName: person ? '人物参考.mp4' : '音色参考.mp3',
    contentType: person ? 'video/mp4' : 'audio/mpeg',
    byteSize: BigInt(24),
    sha256: (person ? '3' : '4').repeat(64),
    platformVersionId: `av-${seed.label}-jm-${person ? '1' : '2'}`,
    platformUploadId: `upl-${seed.label}-jm-${person ? '1' : '2'}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function seedUpload(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `upl-${seed.label}-jm-2`,
    libraryId: `jm-library-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    role: 'voice',
    fileName: '音色参考.mp3',
    contentType: 'audio/mpeg',
    byteSize: BigInt(24),
    sha256: '4'.repeat(64),
    status: 'registered',
    platformVersionId: `av-${seed.label}-jm-2`,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function seedTask(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    name: '合成口播任务',
    kind: 'narration',
    script: '合成测试文案',
    scene: '',
    speed: 4.2,
    budget: 300,
    spent: 0,
    segments: [{ text: '合成测试文案', file: '合成片段.mp4', status: 'complete' }],
    durationSource: 'auto',
    expectedSeconds: null,
    timing: null,
    paceProfile: null,
    paceAnalysis: null,
    shootingMode: 'tripod',
    wardrobe: '',
    tailFrameState: null,
    generationState: null,
    promptHistory: [],
    budgetRequests: [],
    tourSettings: null,
    libraryId: `jm-library-${seed.label}`,
    libraryName: '合成人物与音色',
    materialRevision: 'c'.repeat(16),
    modelProfileKey: null,
    modelConfigVersion: null,
    modelParameters: {},
    createdByUserId: `user-${seed.label}`,
    version: 1,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    deletedAt: null,
    deletedByUserId: null,
  }
}

function seedTaskMedia(seed: JmSeed, ownerNamespace: string, role: 'person' | 'voice'): Row {
  const person = role === 'person'
  return {
    id: `jm-task-media-${seed.label}-${role}`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    role,
    sourceLibraryId: `jm-library-${seed.label}`,
    sourceLibraryName: '合成人物与音色',
    sourceLibraryRevision: 1,
    platformVersionId: `av-${seed.label}-jm-${person ? '1' : '2'}`,
    holderId: `jm-task:jm-task-${seed.label}:${role}`,
    fileName: person ? '人物参考.mp4' : '音色参考.mp3',
    contentType: person ? 'video/mp4' : 'audio/mpeg',
    byteSize: BigInt(24),
    sha256: (person ? '3' : '4').repeat(64),
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function seedOutbox(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-outbox-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    platformVersionId: `av-${seed.label}-jm-old`,
    holderId: `jm-library:jm-library-${seed.label}:voice`,
    operation: 'release',
    status: 'done',
    attempts: 1,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    completedAt: UPDATED_AT,
  }
}

function seedBenchmark(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `upl-${seed.label}-jm-bench`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    fileName: '合成对标视频.mp4',
    contentType: 'video/mp4',
    byteSize: BigInt(24),
    status: 'registered',
    platformVersionId: `av-${seed.label}-jm-bench`,
    sha256: '5'.repeat(64),
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function seedPaceMeasurement(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-pace-measurement-${seed.label}`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    analysisId: 'ana_synthetic_fixture_1',
    status: 'succeeded',
    profileKey: 'analysis-default',
    speed: 4.55,
    spokenCharacters: 15,
    effectiveMs: 3300,
    errorCode: null,
    errorMessage: null,
    evidence: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

function seedTranscription(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-transcription-${seed.label}`,
    taskId: `jm-task-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
    status: 'succeeded',
    profileKey: 'speech-transcribe-seed',
    modelParameters: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: '合成',
    platformTranscriptionId: `spc-seed-${seed.label}`,
    originalText: '合成测试文案',
    rawText: '合成測試文案',
    beforePunctuation: '合成测试文案',
    segments: [],
    punctuationChanges: [],
    timelineSummary: {
      schemaVersion: '1.0',
      sentenceCount: 0,
      wordCount: 0,
      gapCount: 0,
      repeatedLinesPreserved: true,
    },
    timeline: null,
    reviewCount: 0,
    note: '',
    progress: {
      stage: 'complete',
      message: 'complete',
      startedAt: CREATED_AT,
      stageStartedAt: CREATED_AT,
      advancedAt: CREATED_AT,
      updatedAt: UPDATED_AT,
      processedSeconds: 0,
      totalSeconds: null,
      percent: 100,
    },
    error: null,
    backups: [],
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    completedAt: UPDATED_AT,
  }
}

function seedSegmentUpload(seed: JmSeed, ownerNamespace: string): Row {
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

function seedSegmentVersion(seed: JmSeed, ownerNamespace: string): Row {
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

function seedSegmentReview(seed: JmSeed, ownerNamespace: string): Row {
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

function seedSegmentConfirmation(seed: JmSeed, ownerNamespace: string): Row {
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

export type JmFixtureRows = {
  jmLibraries: Row[]
  jmLibraryAssets: Row[]
  jmLibraryUploads: Row[]
  jmLibrarySettings: Row[]
  jmTasks: Row[]
  jmTaskDeletions: Row[]
  jmTaskMedia: Row[]
  jmTaskBenchmarks: Row[]
  jmTranscriptions: Row[]
  jmPaceMeasurements: Row[]
  jmHoldOutbox: Row[]
  jmSegmentUploads: Row[]
  jmSegmentVersions: Row[]
  jmSegmentReviews: Row[]
  jmSegmentConfirmations: Row[]
  jmTourRouteVersions: Row[]
  jmTourOperations: Row[]
  jmFinalCompositions: Row[]
}

export function jmFixtureRows(seed: JmSeed): JmFixtureRows {
  const ownerNamespace = seed.ownerNamespace('jm')
  return {
    jmLibraries: [seedLibrary(seed, ownerNamespace)],
    jmLibraryAssets: [
      seedLibraryAsset(seed, ownerNamespace, 'person'),
      seedLibraryAsset(seed, ownerNamespace, 'voice'),
    ],
    jmLibraryUploads: [seedUpload(seed, ownerNamespace)],
    jmLibrarySettings: [
      {
        id: `jm-setting-${seed.label}`,
        workspaceId: seed.workspaceId,
        ownerNamespace,
        workbench: 'jm',
        defaultLibraryId: null,
        createdAt: CREATED_AT,
        updatedAt: UPDATED_AT,
      },
    ],
    jmTasks: [seedTask(seed, ownerNamespace)],
    jmTaskDeletions: [seedTaskDeletion(seed, ownerNamespace)],
    jmTaskMedia: [
      seedTaskMedia(seed, ownerNamespace, 'person'),
      seedTaskMedia(seed, ownerNamespace, 'voice'),
    ],
    jmTaskBenchmarks: [seedBenchmark(seed, ownerNamespace)],
    jmTranscriptions: [seedTranscription(seed, ownerNamespace)],
    jmPaceMeasurements: [seedPaceMeasurement(seed, ownerNamespace)],
    jmHoldOutbox: [seedOutbox(seed, ownerNamespace)],
    jmSegmentUploads: [seedSegmentUpload(seed, ownerNamespace)],
    jmSegmentVersions: [seedSegmentVersion(seed, ownerNamespace)],
    jmSegmentReviews: [seedSegmentReview(seed, ownerNamespace)],
    jmSegmentConfirmations: [seedSegmentConfirmation(seed, ownerNamespace)],
    jmTourRouteVersions: [seedTourRouteVersion(seed, ownerNamespace)],
    jmTourOperations: [seedTourOperation(seed, ownerNamespace)],
    jmFinalCompositions: [seedFinalComposition(seed, ownerNamespace)],
  }
}

export const jmBatchRows = (business: JmFixtureRows): Record<string, Row[]> => ({
  'business.jm_libraries': business.jmLibraries,
  'business.jm_library_assets': business.jmLibraryAssets,
  'business.jm_library_uploads': business.jmLibraryUploads,
  'business.jm_library_settings': business.jmLibrarySettings,
  'business.jm_tasks': business.jmTasks,
  'business.jm_task_deletions': business.jmTaskDeletions,
  'business.jm_task_media': business.jmTaskMedia,
  'business.jm_task_benchmarks': business.jmTaskBenchmarks,
  'business.jm_transcriptions': business.jmTranscriptions,
  'business.jm_pace_measurements': business.jmPaceMeasurements,
  'business.jm_hold_outbox': business.jmHoldOutbox,
  'business.jm_segment_uploads': business.jmSegmentUploads,
  'business.jm_segment_versions': business.jmSegmentVersions,
  'business.jm_segment_reviews': business.jmSegmentReviews,
  'business.jm_segment_confirmations': business.jmSegmentConfirmations,
  'business.jm_tour_route_versions': business.jmTourRouteVersions,
  'business.jm_tour_operations': business.jmTourOperations,
  'business.jm_final_compositions': business.jmFinalCompositions,
})
