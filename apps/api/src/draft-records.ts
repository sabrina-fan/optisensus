import { rowDate, rowNumber, rowOptionalDate, rowText } from './asset-records.js'

type Row = Record<string, unknown>

export type DraftRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: string
  projectId: string
  title: string
  currentVersion: number
  publishedVersion: number | null
  publishedAt: string | null
  authorizationState: string
  authorizationExpiresAt: string
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type DraftVersionRecord = {
  id: string
  draftId: string
  workspaceId: string
  ownerNamespace: string
  workbench: string
  projectId: string
  version: number
  title: string
  text: string
  createdByUserId: string
  createdAt: string
}

export type DraftReferenceRecord = {
  id: string
  draftId: string
  draftVersionId: string
  workspaceId: string
  ownerNamespace: string
  workbench: string
  projectId: string
  position: number
  assetId: string
  referenceId: string
  createdAt: string
}

export type DraftRenderRequestRecord = {
  id: string
  draftId: string
  draftVersionId: string
  workspaceId: string
  ownerNamespace: string
  workbench: string
  projectId: string
  requestKey: string
  status: string
  createdByUserId: string
  createdAt: string
}

function rowOptionalNumber(row: Row, key: string): number | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string' && value.length > 0) return Number(value)
  return null
}

export function toDraftRecord(row: Row): DraftRecord {
  return {
    id: rowText(row, 'id'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: rowText(row, 'workbench'),
    projectId: rowText(row, 'projectId'),
    title: rowText(row, 'title'),
    currentVersion: rowNumber(row, 'currentVersion'),
    publishedVersion: rowOptionalNumber(row, 'publishedVersion'),
    publishedAt: rowOptionalDate(row, 'publishedAt'),
    authorizationState: rowText(row, 'authorizationState'),
    authorizationExpiresAt: rowDate(row, 'authorizationExpiresAt'),
    createdByUserId: rowText(row, 'createdByUserId'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

export function toDraftVersionRecord(row: Row): DraftVersionRecord {
  return {
    id: rowText(row, 'id'),
    draftId: rowText(row, 'draftId'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: rowText(row, 'workbench'),
    projectId: rowText(row, 'projectId'),
    version: rowNumber(row, 'version'),
    title: rowText(row, 'title'),
    text: rowText(row, 'text'),
    createdByUserId: rowText(row, 'createdByUserId'),
    createdAt: rowDate(row, 'createdAt'),
  }
}

export function toDraftReferenceRecord(row: Row): DraftReferenceRecord {
  return {
    id: rowText(row, 'id'),
    draftId: rowText(row, 'draftId'),
    draftVersionId: rowText(row, 'draftVersionId'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: rowText(row, 'workbench'),
    projectId: rowText(row, 'projectId'),
    position: rowNumber(row, 'position'),
    assetId: rowText(row, 'assetId'),
    referenceId: rowText(row, 'referenceId'),
    createdAt: rowDate(row, 'createdAt'),
  }
}

export function toDraftRenderRequestRecord(row: Row): DraftRenderRequestRecord {
  return {
    id: rowText(row, 'id'),
    draftId: rowText(row, 'draftId'),
    draftVersionId: rowText(row, 'draftVersionId'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: rowText(row, 'workbench'),
    projectId: rowText(row, 'projectId'),
    requestKey: rowText(row, 'requestKey'),
    status: rowText(row, 'status'),
    createdByUserId: rowText(row, 'createdByUserId'),
    createdAt: rowDate(row, 'createdAt'),
  }
}
