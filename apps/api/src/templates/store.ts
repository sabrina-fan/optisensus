import { storedSnapshot, type bundleSource, type StoredTemplateVersion } from './version-storage.ts'
import type {
  JsonValue,
  TemplateKind,
  TemplateStatus,
  TemplateSummary,
  TemplateVersion,
  Workbench,
} from './types.ts'

export type TemplateStoreScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: Workbench
}

export type TemplateCreateInput = {
  [bundleSource]?: string | undefined
  scope: TemplateStoreScope
  kind: TemplateKind
  name: string
  snapshot: JsonValue
  createdByUserId: string
}

export type TemplateUpdateInput = {
  scope: TemplateStoreScope
  kind: TemplateKind
  templateId: string
  expectedVersion: number
  snapshot: JsonValue
  createdByUserId: string
}

export type TemplateCopyInput = {
  scope: TemplateStoreScope
  kind: TemplateKind
  sourceTemplateId: string
  sourceVersion: number
  name: string
  createdByUserId: string
}

export type TemplateReadInput = {
  scope: TemplateStoreScope
  kind: TemplateKind
  templateId: string
  version: number
  purpose: 'historical' | 'new-run'
}

export type TemplateListInput = {
  scope: TemplateStoreScope
  kind: TemplateKind
  includeRetired: boolean
}

export type TemplateRetireInput = {
  scope: TemplateStoreScope
  kind: TemplateKind
  templateId: string
  expectedVersion: number
}

export type TemplateStore = {
  create(input: TemplateCreateInput): Promise<TemplateVersion>
  update(input: TemplateUpdateInput): Promise<TemplateVersion>
  copy(input: TemplateCopyInput): Promise<TemplateVersion>
  read(input: TemplateReadInput): Promise<StoredTemplateVersion>
  list(input: TemplateListInput): Promise<TemplateSummary[]>
  retire(input: TemplateRetireInput): Promise<TemplateSummary>
  disconnect(): Promise<void>
}

type Row = Record<string, unknown>
export type TemplateRow = {
  id: string
  workbench: Workbench
  kind: TemplateKind
  name: string
  status: TemplateStatus
  latestVersion: number
}

function stringField(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw new Error(`模板记录字段 ${key} 损坏`)
}

function numberField(row: Row, key: string): number {
  const value = row[key]
  const parsed = typeof value === 'number' ? value : Number(value)
  if (Number.isSafeInteger(parsed) && parsed >= 1) return parsed
  throw new Error(`模板记录字段 ${key} 损坏`)
}

export function templateRow(row: Row): TemplateRow {
  const workbench = stringField(row, 'workbench')
  const kind = stringField(row, 'kind')
  if (workbench !== 'ic' && workbench !== 'cy' && workbench !== 'jm') {
    throw new Error('模板记录工作台损坏')
  }
  if (kind !== 'workflow' && kind !== 'editing-style' && kind !== 'narration') {
    throw new Error('模板记录类型损坏')
  }
  const status = stringField(row, 'status')
  if (status !== 'active' && status !== 'retired') throw new Error('模板记录状态损坏')
  return {
    id: stringField(row, 'id'),
    workbench,
    kind,
    name: stringField(row, 'name'),
    status,
    latestVersion: numberField(row, 'latestVersion'),
  }
}

export function summaryView(template: TemplateRow): TemplateSummary {
  return {
    templateId: template.id,
    name: template.name,
    kind: template.kind,
    workbench: template.workbench,
    latestVersion: template.latestVersion,
    status: template.status,
  }
}

export function versionView(template: TemplateRow, version: number, row: Row): StoredTemplateVersion {
  return {
    templateId: template.id,
    version,
    name: template.name,
    kind: template.kind,
    workbench: template.workbench,
    ...storedSnapshot(row),
  }
}
