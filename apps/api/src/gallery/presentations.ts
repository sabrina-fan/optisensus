import { parseTemplateSnapshot } from '../templates/snapshot.ts'
import type { TemplateVersion } from '../templates/types.ts'
import {
  parseAuthorization,
  parseCover,
  parsePreview,
  parseStyle,
  parseStyleTemplateSnapshotValue,
  allowedRecord,
  isGalleryIdentifier,
  positiveInteger,
  textOf,
} from './policy-common.ts'
import type { StyleTemplateFrozen, StyleTemplateSnapshot } from './types.ts'

export function snapshotForVersion(version: TemplateVersion): StyleTemplateSnapshot | undefined {
  if (version.kind !== 'editing-style' || version.workbench !== 'cy') return undefined
  return parseStyleTemplateSnapshotValue(version.snapshot)
}

export function frozenFromVersion(
  version: TemplateVersion,
  snapshot: StyleTemplateSnapshot,
): StyleTemplateFrozen {
  return {
    templateId: version.templateId,
    version: version.version,
    name: version.name,
    kind: 'editing-style',
    workbench: 'cy',
    style: snapshot.style,
    cover: snapshot.cover,
    preview: snapshot.preview,
    authorization: snapshot.authorization,
    snapshot,
    snapshotHash: version.snapshotHash,
  }
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

type FrozenIdentity = {
  templateId: string
  version: number
  name: string
  snapshotHash: string
}

type FrozenParts = {
  snapshot: StyleTemplateSnapshot
  style: StyleTemplateFrozen['style']
  cover: StyleTemplateFrozen['cover']
  preview: StyleTemplateFrozen['preview']
  authorization: StyleTemplateFrozen['authorization']
}

function parseFrozenIdentity(record: Record<string, unknown>): FrozenIdentity | undefined {
  if (!isGalleryIdentifier(record.templateId)) return undefined
  const version = positiveInteger(record.version)
  const name = textOf(record.name, 120)
  const snapshotHash = record.snapshotHash
  if (version === undefined || name === undefined) return undefined
  if (record.kind !== 'editing-style' || record.workbench !== 'cy') return undefined
  if (typeof snapshotHash !== 'string' || !/^[0-9a-f]{64}$/u.test(snapshotHash)) return undefined
  return { templateId: record.templateId, version, name, snapshotHash }
}

function parseFrozenParts(record: Record<string, unknown>): FrozenParts | undefined {
  const snapshot = parseStyleTemplateSnapshotValue(record.snapshot)
  const style = parseStyle(record.style)
  const cover = parseCover(record.cover)
  const preview = parsePreview(record.preview)
  const authorization = parseAuthorization(record.authorization)
  if (
    snapshot === undefined ||
    style === undefined ||
    cover === undefined ||
    preview === undefined ||
    authorization === undefined
  ) {
    return undefined
  }
  return { snapshot, style, cover, preview, authorization }
}

function frozenPartsMatch(identity: FrozenIdentity, parts: FrozenParts): boolean {
  if (parseTemplateSnapshot(parts.snapshot).snapshotHash !== identity.snapshotHash) return false
  return (
    sameValue(parts.style, parts.snapshot.style) &&
    sameValue(parts.cover, parts.snapshot.cover) &&
    sameValue(parts.preview, parts.snapshot.preview) &&
    sameValue(parts.authorization, parts.snapshot.authorization)
  )
}

export function parseStyleTemplateFrozen(value: unknown): StyleTemplateFrozen | undefined {
  const allowed = allowedRecord(value, [
    'templateId',
    'version',
    'name',
    'kind',
    'workbench',
    'style',
    'cover',
    'preview',
    'authorization',
    'snapshot',
    'snapshotHash',
  ])
  if (!allowed.ok) return undefined
  const record = allowed.value
  const identity = parseFrozenIdentity(record)
  const parts = parseFrozenParts(record)
  if (!identity || !parts || !frozenPartsMatch(identity, parts)) return undefined
  return {
    templateId: identity.templateId,
    version: identity.version,
    name: identity.name,
    kind: 'editing-style',
    workbench: 'cy',
    style: parts.style,
    cover: parts.cover,
    preview: parts.preview,
    authorization: parts.authorization,
    snapshot: parts.snapshot,
    snapshotHash: identity.snapshotHash,
  }
}
