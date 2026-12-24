import { addMissingMedia, type ImportContext } from './context.ts'
import type { MediaCategory, MediaPurpose, MediaReference, MissingMediaReason, ParsedMedia } from './types.ts'
import { basenameOf, categoryForMime, mimeForFileName, normalizedMime, sha256Hex } from './util.ts'

export type MediaUsage = {
  member: string
  field: string
  purpose: MediaPurpose
  role: string
  referencedBy: string
  mimeType?: string
  displayName?: string
  category?: MediaCategory
  missing?: boolean
  missingReason?: MissingMediaReason
  expectedPath?: string
  storageKey?: string
}

type MediaAccumulator = {
  member: string
  data: Buffer
  sha256: string
  bytes: number
  mimeType: string
  name: string
  category: MediaCategory
  purpose: MediaPurpose
  fields: Set<string>
}

const PURPOSE_PRIORITY: Record<MediaPurpose, number> = { source: 1, reference: 2, cover: 3, output: 4 }

function resolvedMime(usage: MediaUsage): string {
  const raw = usage.mimeType ?? mimeForFileName(usage.displayName ?? usage.member)
  return normalizedMime(raw) || 'application/octet-stream'
}

function missingReference(usage: MediaUsage, sourceProjectId: string): MediaReference {
  return {
    sourceProjectId,
    field: usage.field,
    member: usage.member,
    status: 'missing',
    role: usage.role,
    referencedBy: usage.referencedBy,
    mimeType: resolvedMime(usage),
  }
}

function resolvedReference(usage: MediaUsage, sourceProjectId: string, data: Buffer): MediaReference {
  return {
    sourceProjectId,
    field: usage.field,
    member: usage.member,
    status: 'resolved',
    role: usage.role,
    referencedBy: usage.referencedBy,
    mimeType: resolvedMime(usage),
    bytes: data.length,
    sha256: sha256Hex(data),
  }
}

function addMissingUsage(ctx: ImportContext, usage: MediaUsage, sourceProjectId: string): void {
  addMissingMedia(ctx, {
    projectSourceId: sourceProjectId,
    field: usage.field,
    expectedPath: usage.expectedPath ?? usage.member,
    reason: usage.missingReason ?? 'member_missing',
    ...(usage.storageKey !== undefined ? { storageKey: usage.storageKey } : {}),
  })
}

function accumulateMedia(accumulators: Map<string, MediaAccumulator>, usage: MediaUsage, data: Buffer): void {
  const mimeType = resolvedMime(usage)
  const existing = accumulators.get(usage.member)
  if (existing !== undefined) {
    existing.fields.add(usage.field)
    if (PURPOSE_PRIORITY[usage.purpose] > PURPOSE_PRIORITY[existing.purpose]) existing.purpose = usage.purpose
    return
  }
  const name = usage.displayName ?? basenameOf(usage.member)
  accumulators.set(usage.member, {
    member: usage.member,
    data,
    sha256: sha256Hex(data),
    bytes: data.length,
    mimeType,
    name,
    category: usage.category ?? categoryForMime(mimeType),
    purpose: usage.purpose,
    fields: new Set([usage.field]),
  })
}

function finalizeMedia(accumulators: Map<string, MediaAccumulator>): ParsedMedia[] {
  return [...accumulators.values()]
    .sort((left, right) => (left.member < right.member ? -1 : left.member > right.member ? 1 : 0))
    .map((item) => ({
      archiveMember: item.member,
      fields: [...item.fields],
      name: item.name,
      category: item.category,
      purpose: item.purpose,
      mimeType: item.mimeType,
      bytes: item.bytes,
      sha256: item.sha256,
      data: item.data,
    }))
}

export function buildMedia(
  ctx: ImportContext,
  sourceProjectId: string,
  usages: readonly MediaUsage[],
): { media: ParsedMedia[]; references: MediaReference[] } {
  const accumulators = new Map<string, MediaAccumulator>()
  const references: MediaReference[] = []
  for (const usage of usages) {
    if (usage.missing === true) {
      addMissingUsage(ctx, usage, sourceProjectId)
      references.push(missingReference(usage, sourceProjectId))
      continue
    }
    const data = ctx.members.get(usage.member)
    if (data === undefined) {
      addMissingUsage(ctx, usage, sourceProjectId)
      references.push(missingReference(usage, sourceProjectId))
      continue
    }
    references.push(resolvedReference(usage, sourceProjectId, data))
    accumulateMedia(accumulators, usage, data)
  }
  return { media: finalizeMedia(accumulators), references }
}

export function sourceFilesFor(
  ctx: ImportContext,
  excluded: Set<string>,
): {
  path: string
  bytes: number
  sha256: string
}[] {
  return [...ctx.members.entries()]
    .filter(([path]) => !excluded.has(path))
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([path, data]) => ({ path, bytes: data.length, sha256: sha256Hex(data) }))
}
