import { parseStyleTemplateFrozen } from './presentations.ts'
import type {
  CoverSource,
  GalleryAuthorization,
  GalleryBindingKind,
  GalleryBindingSnapshot,
  GalleryEntryRecord,
  GalleryHistoryClipRecord,
  GalleryKind,
  GalleryLibrary,
  GalleryTaskItemRecord,
  GalleryTaskRecord,
  PreviewSource,
  StyleTemplateFrozen,
} from './types.ts'

type Row = Record<string, unknown>

function textOf(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw new Error(`风格图鉴记录字段 ${key} 损坏`)
}

function nullableTextOf(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`风格图鉴记录字段 ${key} 损坏`)
}

function integerOf(row: Row, key: string): number {
  const value = row[key]
  const parsed = typeof value === 'number' ? value : Number(value)
  if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed
  throw new Error(`风格图鉴记录字段 ${key} 损坏`)
}

function isoOf(value: unknown, key: string): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string' && Number.isFinite(Date.parse(value))) {
    return new Date(value).toISOString()
  }
  throw new Error(`风格图鉴记录时间字段 ${key} 损坏`)
}

function isoField(row: Row, key: string): string {
  return isoOf(row[key], key)
}

function nullableIsoField(row: Row, key: string): string | null {
  const value = row[key]
  return value === null || value === undefined ? null : isoOf(value, key)
}

function authorizationOfRow(row: Row): GalleryAuthorization {
  const status = textOf(row, 'licenseStatus')
  if (status !== 'authorized' && status !== 'unauthorized' && status !== 'expired') {
    throw new Error('风格图鉴授权状态损坏')
  }
  return {
    status,
    scope: textOf(row, 'licenseScope'),
    licenseId: nullableTextOf(row, 'licenseId'),
    expiresAt: nullableIsoField(row, 'licenseExpiresAt'),
  }
}

export function entryOfRow(row: Row): GalleryEntryRecord {
  return {
    id: textOf(row, 'id'),
    workspaceId: textOf(row, 'workspaceId'),
    ownerNamespace: textOf(row, 'ownerNamespace'),
    workbench: 'cy',
    entryKey: textOf(row, 'entryKey'),
    library: textOf(row, 'library') as GalleryLibrary,
    kind: textOf(row, 'kind') as GalleryKind,
    name: textOf(row, 'name'),
    family: textOf(row, 'family'),
    note: textOf(row, 'note'),
    coverSource: textOf(row, 'coverSource') as CoverSource,
    previewSource: nullableTextOf(row, 'previewSource') as PreviewSource | null,
    authorization: authorizationOfRow(row),
    createdByUserId: textOf(row, 'createdByUserId'),
    createdAt: isoField(row, 'createdAt'),
    updatedAt: isoField(row, 'updatedAt'),
  }
}

export function clipOfRow(row: Row): GalleryHistoryClipRecord {
  const status = textOf(row, 'status')
  if (status !== 'ready' && status !== 'deleted') throw new Error('历史成片状态损坏')
  return {
    id: textOf(row, 'id'),
    workspaceId: textOf(row, 'workspaceId'),
    ownerNamespace: textOf(row, 'ownerNamespace'),
    workbench: 'cy',
    projectId: textOf(row, 'projectId'),
    title: textOf(row, 'title'),
    version: integerOf(row, 'version'),
    status,
    authorization: authorizationOfRow(row),
    createdByUserId: textOf(row, 'createdByUserId'),
    createdAt: isoField(row, 'createdAt'),
    updatedAt: isoField(row, 'updatedAt'),
  }
}

function frozenOfRow(row: Row): StyleTemplateFrozen {
  const frozen = parseStyleTemplateFrozen(row.templateFrozen)
  if (!frozen) throw new Error('风格任务模板冻结数据损坏')
  return frozen
}

export function taskOfRow(row: Row): GalleryTaskRecord {
  return {
    id: textOf(row, 'id'),
    workspaceId: textOf(row, 'workspaceId'),
    ownerNamespace: textOf(row, 'ownerNamespace'),
    workbench: 'cy',
    projectId: textOf(row, 'projectId'),
    title: textOf(row, 'title'),
    templateId: textOf(row, 'templateId'),
    templateVersion: integerOf(row, 'templateVersion'),
    templateSnapshotHash: textOf(row, 'templateSnapshotHash'),
    templateFrozen: frozenOfRow(row),
    createdByUserId: textOf(row, 'createdByUserId'),
    createdAt: isoField(row, 'createdAt'),
  }
}

function bindingOfRow(row: Row): GalleryBindingSnapshot {
  const binding = row.binding
  if (typeof binding !== 'object' || binding === null || Array.isArray(binding)) {
    throw new Error('风格任务条目绑定损坏')
  }
  return binding as GalleryBindingSnapshot
}

export function taskItemOfRow(row: Row): GalleryTaskItemRecord {
  const bindingKind = textOf(row, 'bindingKind')
  if (
    bindingKind !== 'gallery-reference' &&
    bindingKind !== 'gallery-style' &&
    bindingKind !== 'history-footage' &&
    bindingKind !== 'none'
  ) {
    throw new Error('风格任务条目类型损坏')
  }
  return {
    id: textOf(row, 'id'),
    taskId: textOf(row, 'taskId'),
    workspaceId: textOf(row, 'workspaceId'),
    ownerNamespace: textOf(row, 'ownerNamespace'),
    workbench: 'cy',
    projectId: textOf(row, 'projectId'),
    position: integerOf(row, 'position'),
    itemKey: textOf(row, 'itemKey'),
    label: textOf(row, 'label'),
    bindingKind: bindingKind as GalleryBindingKind,
    sourceId: nullableTextOf(row, 'sourceId'),
    binding: bindingOfRow(row),
    createdAt: isoField(row, 'createdAt'),
  }
}
