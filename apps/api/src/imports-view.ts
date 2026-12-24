import type { ProjectImportRecord } from './imports-store.ts'

export function importRecordView(record: ProjectImportRecord): Record<string, unknown> {
  return {
    id: record.id,
    preflightId: record.preflightId,
    format: { kind: record.format, version: record.formatVersion },
    archive: { sha256: record.archiveSha256, byteSize: record.archiveByteSize },
    source: {
      projectId: record.sourceProjectId,
      version: record.sourceVersion,
      digest: record.sourceDigest,
    },
    project: { id: record.projectId, name: record.name, version: 1 },
    report: record.report,
    createdAt: record.createdAt,
  }
}
