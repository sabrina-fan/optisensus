import { randomUUID } from 'node:crypto'
import {
  connectGeneratedClient,
  type BusinessModels,
  type BusinessTransaction,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  bundleSource,
  storedSnapshot,
  versionData,
  type StoredTemplateVersion,
} from './templates/version-storage.ts'
import { parseStyleTemplateSnapshotValue } from './gallery/policy-common.ts'
import { sameStyle } from './templates/reuse.ts'
import { TemplateError } from './templates/errors.ts'
import { assertKindWorkbench } from './templates/kind-workbench.ts'
import { parseTemplateSnapshot } from './templates/snapshot.ts'
import type { JsonValue, TemplateKind, TemplateSummary, TemplateVersion } from './templates/types.ts'

type Row = Record<string, unknown>

export type { TemplateStore, TemplateStoreScope } from './templates/store.ts'
import type {
  TemplateStore,
  TemplateStoreScope,
  TemplateCopyInput,
  TemplateCreateInput,
  TemplateListInput,
  TemplateReadInput,
  TemplateRetireInput,
  TemplateUpdateInput,
} from './templates/store.ts'

import { type TemplateRow, templateRow, summaryView, versionView } from './templates/store.ts'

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

type TemplatePolicy = {
  requireActive(id: string): Promise<void>
  requireIndependent(snapshot: JsonValue, writtenAt?: Date): Promise<void>
}

// 旧版编辑沿模板版本回溯，另存则沿首版相同摘要回溯，不使用名称推断血缘。
function predecessors(row: Row): Row {
  if (row.version === 1) return { snapshotHash: row.snapshotHash, createdAt: { lte: row.createdAt } }
  return { templateId: row.templateId, version: { lt: row.version } }
}

async function checkIndependent(
  db: BusinessTransaction,
  scope: TemplateStoreScope,
  snapshot: JsonValue,
  policy: TemplatePolicy,
  current?: StoredTemplateVersion,
) {
  const parsed = parseStyleTemplateSnapshotValue(snapshot)
  if (!parsed) return
  if (!current) await policy.requireIndependent(snapshot)
  const templates = await db.template.findMany({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: 'cy',
      kind: 'editing-style',
    },
    select: { id: true },
  })
  const ids = templates.map((row) => row.id)
  const match = [
    { snapshot: { path: ['style'], equals: parsed.style } },
    { snapshot: { path: ['snapshot', 'style'], equals: parsed.style } },
  ]
  let candidates: Row[] = match
  if (current) {
    const key = { templateId: current.templateId, version: current.version }
    const row = await db.templateVersion.findFirst({ where: key, select: { createdAt: true } })
    if (!row) throw new TemplateError('TEMPLATE_VERSION_NOT_FOUND', 'template version not found')
    candidates = [key, { createdAt: { lte: row.createdAt }, OR: match }]
  }
  const seen = new Set<unknown>()

  while (candidates.length) {
    const rows = await db.templateVersion.findMany({
      where: { AND: [{ templateId: { in: ids } }, { OR: candidates }] },
    })
    candidates = []
    for (const row of rows) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      const saved = storedSnapshot(row)
      if (saved[bundleSource]) throw new TemplateError('TEMPLATE_UNAUTHORIZED', 'missing template lineage')
      await policy.requireIndependent(
        saved.snapshot,
        row.createdAt instanceof Date ? row.createdAt : undefined,
      )
      candidates.push(predecessors(row))
    }
  }
}

async function checkVersion(
  db: BusinessTransaction,
  scope: TemplateStoreScope,
  version: StoredTemplateVersion,
  policy: TemplatePolicy,
) {
  if (version.kind !== 'editing-style') return
  const source = version[bundleSource]
  if (source) return policy.requireActive(source)
  await checkIndependent(db, scope, version.snapshot, policy, version)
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
  policy: TemplatePolicy,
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
      const version = versionView(existing, input.expectedVersion, prior)
      await checkVersion(transaction, input.scope, version, policy)
      source = version[bundleSource]
      if (!sameStyle(version.snapshot, parsed.snapshot))
        await checkIndependent(transaction, input.scope, parsed.snapshot, policy)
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
  policy: TemplatePolicy,
): Promise<TemplateVersion> {
  const source = await readTemplate(templateClient, {
    scope: input.scope,
    kind: input.kind,
    templateId: input.sourceTemplateId,
    version: input.sourceVersion,
    purpose: 'historical',
  })
  if (source.kind === 'editing-style')
    await templateClient.$transaction((tx) => checkVersion(tx, input.scope, source, policy))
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

export async function connectTemplateStore(
  templatesUrl: string,
  policy: TemplatePolicy,
): Promise<TemplateStore> {
  const templateClient = await connectGeneratedClient('business', templatesUrl)
  return {
    async create(input) {
      const source = input[bundleSource]
      if (source) await policy.requireActive(source)
      else if (input.kind === 'editing-style')
        await templateClient.$transaction((tx) => checkIndependent(tx, input.scope, input.snapshot, policy))
      return createTemplate(templateClient, input, `tpl_${randomUUID()}`)
    },
    update: (input) => updateTemplate(templateClient, input, policy),
    copy: (input) => copyTemplate(templateClient, input, policy),
    read: async (input) => {
      const version = await readTemplate(templateClient, input)
      if (input.purpose === 'new-run' && version.kind === 'editing-style')
        await templateClient.$transaction((tx) => checkVersion(tx, input.scope, version, policy))
      return version
    },
    list: (input) => listTemplates(templateClient, input),
    retire: (input) => retireTemplate(templateClient, input),
    disconnect: () => templateClient.$disconnect(),
  }
}
