import type { MediaKind, MediaVersion } from './positioning-types.ts'

const MEDIA_KINDS: readonly MediaKind[] = ['material', 'sample', 'final', 'output']

function nonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function validIdentity(version: MediaVersion): boolean {
  return nonEmptyText(version.id) && nonEmptyText(version.filename) && nonEmptyText(version.marker)
}

function validRevisionKind(version: MediaVersion): boolean {
  return Number.isSafeInteger(version.revision) && MEDIA_KINDS.includes(version.kind)
}

function validSourceMapping(version: MediaVersion): boolean {
  return nonEmptyText(version.source) && typeof version.mapping === 'object' && version.mapping !== null
}

export function validVersionShape(version: MediaVersion | null | undefined): version is MediaVersion {
  if (version === null || version === undefined) return false
  return validIdentity(version) && validRevisionKind(version) && validSourceMapping(version)
}
