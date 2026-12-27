import { randomUUID } from 'node:crypto'
import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  bundleSource,
  storedSnapshot,
  versionData,
  type StoredTemplateVersion,
} from './templates/version-storage.js'
import { TemplateError } from './templates/errors.js'
import { assertKindWorkbench } from './templates/kind-workbench.js'
import { parseTemplateSnapshot } from './templates/snapshot.js'
import type {
  JsonValue,
  TemplateKind,
  TemplateStatus,
  TemplateSummary,
  TemplateVersion,
  Workbench,
} from './templates/types.js'

type Row = Record<string, unknown>

export type TemplateStoreScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: Workbench
}

type TemplateCreateInput = {
  [bundleSource]?: string | undefined
  scope: TemplateStoreScope
  kind: TemplateKind
  name: string
  snapshot: JsonValue
  createdByUserId: string
}

type TemplateUpdateInput = {
  scope: TemplateStoreScope
  kind: TemplateKind
  templateId: string
  expectedVersion: number
  snapshot: JsonValue
  createdByUserId: string
}

type TemplateCopyInput = {
  scope: TemplateStoreScope
  kind: TemplateKind
  sourceTemplateId: string
  sourceVersion: number
  name: string
  createdByUserId: string
}

type TemplateReadInput = {
  scope: TemplateStoreScope
  kind: TemplateKind
  templateId: string
  version: number
  purpose: 'historical' | 'new-run'
}

type TemplateListInput = {
  scope: TemplateStoreScope
  kind: TemplateKind
  includeRetired: boolean
}

type TemplateRetireInput = {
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

type TemplateRow = {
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

function templateRow(row: Row): TemplateRow {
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

function summaryView(template: TemplateRow): TemplateSummary {
  return {
    templateId: template.id,
    name: template.name,
    kind: template.kind,
    workbench: template.workbench,
    latestVersion: template.latestVersion,
    status: template.status,
  }
}

function versionView(template: TemplateRow, version: number, row: Row): StoredTemplateVersion {
  return {
    templateId: template.id,
    version,
    name: template.name,
    kind: template.kind,
    workbench: template.workbench,
    ...storedSnapshot(row),
  }
}

function uniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

async function templateFor(
  templateClient: BusinessModels,
  scope: TemplateStoreScope,
  kind: TemplateKind,
  templateId: string,
): Promise<TemplateRow | null> {
  const row = await templateClient.template.findFirst({
    where: {
      id: templateId,
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      kind,
    },
  })
  return row ? templateRow(row) : null
}

function whereOf(scope: TemplateStoreScope, kind: TemplateKind, templateId: string) {
  return {
    id: templateId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    kind,
  }
}

async function createTemplate(
  templateClient: ConnectedBusinessClient,
  input: TemplateCreateInput,
  templateId: string,
): Promise<TemplateVersion> {
  assertKindWorkbench(input.scope.workbench, input.kind)
  const active = await templateClient.template.findFirst({
    where: {
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      workbench: input.scope.workbench,
      kind: input.kind,
      name: input.name,
      status: 'active',
    },
  })
  if (active) throw new TemplateError('TEMPLATE_NAME_CONFLICT', 'active template name already exists')
  const parsed = parseTemplateSnapshot(input.snapshot)
  try {
    await templateClient.$transaction(async (transaction) => {
      await transaction.template.create({
        data: {
          id: templateId,
          workspaceId: input.scope.workspaceId,
          ownerNamespace: input.scope.ownerNamespace,
          workbench: input.scope.workbench,
          kind: input.kind,
          name: input.name,
          status: 'active',
          latestVersion: 1,
          createdByUserId: input.createdByUserId,
          updatedAt: new Date(),
        },
      })
      await transaction.templateVersion.create({
        data: versionData(input.createdByUserId, templateId, 1, parsed, input[bundleSource]),
      })
    })
  } catch (error) {
    if (uniqueViolation(error)) {
      throw new TemplateError('TEMPLATE_NAME_CONFLICT', 'active template name already exists')
    }
    throw error
  }
  return {
    templateId,
    version: 1,
    name: input.name,
    kind: input.kind,
    workbench: input.scope.workbench,
    snapshot: parsed.snapshot,
    snapshotHash: parsed.snapshotHash,
  }
}

async function updateTemplate(
  templateClient: ConnectedBusinessClient,
  input: TemplateUpdateInput,
): Promise<TemplateVersion> {
  assertKindWorkbench(input.scope.workbench, input.kind)
  const parsed = parseTemplateSnapshot(input.snapshot)
  return templateClient.$transaction(async (transaction) => {
    const existing = await templateFor(transaction, input.scope, input.kind, input.templateId)
    if (!existing) throw new TemplateError('TEMPLATE_NOT_FOUND', 'template not found')
    if (existing.status === 'retired') throw new TemplateError('TEMPLATE_RETIRED', 'template is retired')
    if (existing.latestVersion !== input.expectedVersion) {
      throw new TemplateError('TEMPLATE_VERSION_CONFLICT', 'template version changed')
    }
    let source: string | undefined
    if (input.kind === 'editing-style') {
      const prior = await transaction.templateVersion.findFirst({
        where: { templateId: input.templateId, version: input.expectedVersion },
      })
      if (!prior) throw new TemplateError('TEMPLATE_VERSION_NOT_FOUND', 'template version not found')
      source = storedSnapshot(prior)[bundleSource]
    }
    const nextVersion = input.expectedVersion + 1
    const updated = await transaction.template.updateMany({
      where: {
        ...whereOf(input.scope, input.kind, input.templateId),
        latestVersion: input.expectedVersion,
        status: 'active',
      },
      data: { latestVersion: nextVersion, updatedAt: new Date() },
    })
    if (updated.count === 0) {
      const current = await templateFor(transaction, input.scope, input.kind, input.templateId)
      if (!current) throw new TemplateError('TEMPLATE_NOT_FOUND', 'template not found')
      if (current.status === 'retired') throw new TemplateError('TEMPLATE_RETIRED', 'template is retired')
      throw new TemplateError('TEMPLATE_VERSION_CONFLICT', 'template version changed')
    }
    const created = await transaction.templateVersion.create({
      data: versionData(input.createdByUserId, input.templateId, nextVersion, parsed, source),
    })
    return versionView({ ...existing, latestVersion: nextVersion }, nextVersion, created)
  })
}

async function readTemplate(
  templateClient: ConnectedBusinessClient,
  input: TemplateReadInput,
): Promise<StoredTemplateVersion> {
  assertKindWorkbench(input.scope.workbench, input.kind)
  const template = await templateFor(templateClient, input.scope, input.kind, input.templateId)
  if (!template) throw new TemplateError('TEMPLATE_NOT_FOUND', 'template not found')
  if (input.purpose === 'new-run' && template.status === 'retired') {
    throw new TemplateError('TEMPLATE_RETIRED', 'template is retired')
  }
  const row = await templateClient.templateVersion.findFirst({
    where: { templateId: template.id, version: input.version },
  })
  if (!row) throw new TemplateError('TEMPLATE_VERSION_NOT_FOUND', 'template version not found')
  return versionView(template, input.version, row)
}

async function copyTemplate(
  templateClient: ConnectedBusinessClient,
  input: TemplateCopyInput,
  checkSource: CheckSource,
): Promise<TemplateVersion> {
  const source = await readTemplate(templateClient, {
    scope: input.scope,
    kind: input.kind,
    templateId: input.sourceTemplateId,
    version: input.sourceVersion,
    purpose: 'historical',
  })
  await checkSource(source[bundleSource])
  return createTemplate(
    templateClient,
    {
      scope: input.scope,
      kind: input.kind,
      name: input.name,
      snapshot: source.snapshot,
      [bundleSource]: source[bundleSource],
      createdByUserId: input.createdByUserId,
    },
    `tpl_${randomUUID()}`,
  )
}

async function listTemplates(
  templateClient: ConnectedBusinessClient,
  input: TemplateListInput,
): Promise<TemplateSummary[]> {
  assertKindWorkbench(input.scope.workbench, input.kind)
  const rows = await templateClient.template.findMany({
    where: {
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      workbench: input.scope.workbench,
      kind: input.kind,
      ...(input.includeRetired ? {} : { status: 'active' }),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(templateRow).map(summaryView)
}

async function retireTemplate(
  templateClient: ConnectedBusinessClient,
  input: TemplateRetireInput,
): Promise<TemplateSummary> {
  assertKindWorkbench(input.scope.workbench, input.kind)
  return templateClient.$transaction(async (transaction) => {
    const existing = await templateFor(transaction, input.scope, input.kind, input.templateId)
    if (!existing) throw new TemplateError('TEMPLATE_NOT_FOUND', 'template not found')
    if (existing.latestVersion !== input.expectedVersion) {
      throw new TemplateError('TEMPLATE_VERSION_CONFLICT', 'template version changed')
    }
    if (existing.status === 'retired') return summaryView(existing)
    const updated = await transaction.template.updateMany({
      where: {
        ...whereOf(input.scope, input.kind, input.templateId),
        latestVersion: input.expectedVersion,
      },
      data: { status: 'retired', updatedAt: new Date() },
    })
    if (updated.count === 0) {
      throw new TemplateError('TEMPLATE_VERSION_CONFLICT', 'template version changed')
    }
    return summaryView({ ...existing, status: 'retired' })
  })
}

type CheckSource = (id: string | undefined) => Promise<void>

export async function connectTemplateStore(
  templatesUrl: string,
  checkSource: CheckSource,
): Promise<TemplateStore> {
  const templateClient = await connectGeneratedClient('business', templatesUrl)
  return {
    create: (input) => createTemplate(templateClient, input, `tpl_${randomUUID()}`),
    update: (input) => updateTemplate(templateClient, input),
    copy: (input) => copyTemplate(templateClient, input, checkSource),
    read: async (input) => {
      const version = await readTemplate(templateClient, input)
      if (input.purpose === 'new-run') await checkSource(version[bundleSource])
      return version
    },
    list: (input) => listTemplates(templateClient, input),
    retire: (input) => retireTemplate(templateClient, input),
    disconnect: () => templateClient.$disconnect(),
  }
}
