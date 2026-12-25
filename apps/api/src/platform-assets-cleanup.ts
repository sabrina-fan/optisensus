export type PlatformCleanupReport = {
  scanned: number
  markedVersions: number
  deletedVersions: number
  deletedObjects: number
  cleanedUploads: number
  cleanedWrites: number
  retained: number
}

function nonNegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined
}

export function parseCleanupReport(value: unknown): PlatformCleanupReport | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const entry = value as Record<string, unknown>
  const fields = {
    scanned: nonNegativeInt(entry.scanned),
    markedVersions: nonNegativeInt(entry.markedVersions),
    deletedVersions: nonNegativeInt(entry.deletedVersions),
    deletedObjects: nonNegativeInt(entry.deletedObjects),
    cleanedUploads: nonNegativeInt(entry.cleanedUploads),
    cleanedWrites: nonNegativeInt(entry.cleanedWrites),
    retained: nonNegativeInt(entry.retained),
  }
  return Object.values(fields).every((item) => item !== undefined)
    ? (fields as PlatformCleanupReport)
    : undefined
}
