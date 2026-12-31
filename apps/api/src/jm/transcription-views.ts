import type { PlatformUpload } from '../platform-assets.client.ts'
import type {
  JmJsonObject,
  JmPunctuationChangeRecord,
  JmTaskBenchmarkRecord,
  JmTranscribeModel,
  JmTranscriptionBackupRecord,
  JmTranscriptionErrorRecord,
  JmTranscriptionProgressRecord,
  JmTranscriptionRecord,
  JmTranscriptionSegmentRecord,
  JmTranscriptionStatus,
  JmTranscriptionTimelineSummaryRecord,
} from './types.ts'

export type JmBenchmarkView = {
  durationSeconds: number | null
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  createdAt: string
  updatedAt: string
}

export type JmBenchmarkUploadView = {
  uploadId: string
  status: string
  fileName: string
  contentType: string
  byteSize: number
  retentionClass: string
  partSizeBytes: number
  partCount: number
  uploadedParts: { partNumber: number; byteSize: number; sha256: string }[]
  expiresAt: string
  graceUntil: string
  uploadGrant?: NonNullable<PlatformUpload['uploadGrant']>
  versionId?: string
}

export type JmTranscriptionView = {
  status: JmTranscriptionStatus
  transcriptionId: string | null
  profileKey: string | null
  parameters: JmJsonObject
  transcribeModel: JmTranscribeModel
  keywords: string
  progress: JmTranscriptionProgressRecord | null
  originalText: string | null
  rawText: string | null
  beforePunctuation: string | null
  segments: JmTranscriptionSegmentRecord[]
  punctuationChanges: JmPunctuationChangeRecord[]
  timelineSummary: JmTranscriptionTimelineSummaryRecord | null
  reviewCount: number
  note: string
  error: JmTranscriptionErrorRecord | null
  backups: JmTranscriptionBackupRecord[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export function benchmarkView(record: JmTaskBenchmarkRecord): JmBenchmarkView {
  if (record.status !== 'registered' || record.sha256 === null) {
    throw new Error('JM 对标视频尚未完成登记')
  }
  return {
    durationSeconds: record.durationSeconds,
    fileName: record.fileName,
    contentType: record.contentType,
    byteSize: record.byteSize,
    sha256: record.sha256,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

export function benchmarkUploadView(upload: PlatformUpload): JmBenchmarkUploadView {
  return {
    uploadId: upload.uploadId,
    status: upload.status,
    fileName: upload.fileName,
    contentType: upload.contentType,
    byteSize: upload.byteSize,
    retentionClass: upload.retentionClass,
    partSizeBytes: upload.partSizeBytes,
    partCount: upload.partCount,
    uploadedParts: upload.uploadedParts.map((part) => ({ ...part })),
    expiresAt: upload.expiresAt,
    graceUntil: upload.graceUntil,
    ...(upload.uploadGrant === undefined ? {} : { uploadGrant: { ...upload.uploadGrant } }),
    ...(upload.versionId === undefined ? {} : { versionId: upload.versionId }),
  }
}

export function transcriptionView(record: JmTranscriptionRecord): JmTranscriptionView {
  return {
    status: record.status,
    transcriptionId: record.platformTranscriptionId,
    profileKey: record.profileKey,
    parameters: { ...record.parameters },
    transcribeModel: record.transcribeModel,
    keywords: record.keywords,
    progress: record.progress === null ? null : { ...record.progress },
    originalText: record.originalText,
    rawText: record.rawText,
    beforePunctuation: record.beforePunctuation,
    segments: record.segments.map((segment) => ({
      ...segment,
      reasons: [...segment.reasons],
      uncertainWords: [...segment.uncertainWords],
    })),
    punctuationChanges: record.punctuationChanges.map((change) => ({ ...change })),
    timelineSummary: record.timelineSummary === null ? null : { ...record.timelineSummary },
    reviewCount: record.reviewCount,
    note: record.note,
    error: record.error === null ? null : { ...record.error },
    backups: record.backups.map((backup) => ({ ...backup })),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    completedAt: record.completedAt,
  }
}
