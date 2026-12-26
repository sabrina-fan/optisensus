import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import {
  proposalRecord,
  proposalRow,
  referenceAnalysisRecord,
  referenceAnalysisRow,
  stateRecord,
  stateRow,
} from './reference-proposals/records.js'
import type {
  ProposalContent,
  ProposalHistoryEntry,
  ProposalRecord,
  ReferenceAnalysisRecord,
  ReferenceScope,
  ReferenceState,
} from './reference-proposals/types.js'

type Row = Record<string, unknown>

type ProposalUpdate = {
  content: ProposalContent
  history: ProposalHistoryEntry[]
  revision: number
  editedByUserId: string
  updatedAt: string
}

export type ReferenceStore = {
  replaceVision(record: ReferenceAnalysisRecord, token: string): Promise<boolean>
  visionHistory(scope: ReferenceScope, userId: string): Promise<ReferenceAnalysisRecord[]>
  createAnalysis(record: ReferenceAnalysisRecord): Promise<ReferenceAnalysisRecord>
  findAnalysis(scope: ReferenceScope, id: string): Promise<ReferenceAnalysisRecord | null>
  findAnalysisByRequestKey(scope: ReferenceScope, requestKey: string): Promise<ReferenceAnalysisRecord | null>
  listAnalyses(scope: ReferenceScope): Promise<ReferenceAnalysisRecord[]>
  createProposal(record: ProposalRecord): Promise<ProposalRecord>
  findProposal(scope: ReferenceScope, id: string): Promise<ProposalRecord | null>
  findProposalByRequestKey(scope: ReferenceScope, requestKey: string): Promise<ProposalRecord | null>
  listProposals(scope: ReferenceScope): Promise<ProposalRecord[]>
  updateProposal(
    scope: ReferenceScope,
    id: string,
    expectedRevision: number,
    update: ProposalUpdate,
  ): Promise<boolean>
  findState(scope: ReferenceScope): Promise<ReferenceState | null>
  saveState(record: ReferenceState): Promise<ReferenceState>
  disconnect(): Promise<void>
}

function checkedScope(scope: ReferenceScope): ReferenceScope {
  const valid =
    scope.workbench === 'cy' &&
    scope.workspaceId.length > 0 &&
    scope.ownerNamespace.length > 0 &&
    scope.projectId.length > 0
  if (!valid) throw new Error('参考片数据范围无效')
  return scope
}

function scopeWhere(scope: ReferenceScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

async function analysesOf(
  client: ConnectedBusinessClient,
  scope: ReferenceScope,
): Promise<ReferenceAnalysisRecord[]> {
  const rows = await client.projectReferenceAnalysis.findMany({
    where: { ...scopeWhere(scope), NOT: { id: { startsWith: 'cyref-vis-' } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(referenceAnalysisRecord)
}

async function proposalsOf(
  client: ConnectedBusinessClient,
  scope: ReferenceScope,
): Promise<ProposalRecord[]> {
  const rows = await client.projectStyleProposal.findMany({
    where: scopeWhere(scope),
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(proposalRecord)
}

function stateUpdatable(row: Row): Row {
  return {
    kind: row.kind,
    bindingKey: row.bindingKey,
    stateJson: row.stateJson,
    activeProposalId: row.activeProposalId,
    updatedByUserId: row.updatedByUserId,
    updatedAt: row.updatedAt,
  }
}

function analysisOperations(
  client: ConnectedBusinessClient,
): Pick<ReferenceStore, 'createAnalysis' | 'findAnalysis' | 'findAnalysisByRequestKey' | 'listAnalyses'> {
  return {
    async createAnalysis(record) {
      const row = await client.projectReferenceAnalysis.create({
        data: referenceAnalysisRow({ ...record, scope: checkedScope(record.scope) }),
      })
      return referenceAnalysisRecord(row)
    },
    async findAnalysis(scope, id) {
      if (id.startsWith('cyref-vis-')) return null
      const row = await client.projectReferenceAnalysis.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), id },
      })
      return row ? referenceAnalysisRecord(row) : null
    },
    async findAnalysisByRequestKey(scope, requestKey) {
      const row = await client.projectReferenceAnalysis.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), requestKey },
      })
      return row ? referenceAnalysisRecord(row) : null
    },
    listAnalyses: (scope) => analysesOf(client, checkedScope(scope)),
  }
}

function proposalOperations(
  client: ConnectedBusinessClient,
): Pick<
  ReferenceStore,
  'createProposal' | 'findProposal' | 'findProposalByRequestKey' | 'listProposals' | 'updateProposal'
> {
  return {
    async createProposal(record) {
      const row = await client.projectStyleProposal.create({
        data: proposalRow({ ...record, scope: checkedScope(record.scope) }),
      })
      return proposalRecord(row)
    },
    async findProposal(scope, id) {
      const row = await client.projectStyleProposal.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), id },
      })
      return row ? proposalRecord(row) : null
    },
    async findProposalByRequestKey(scope, requestKey) {
      const row = await client.projectStyleProposal.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), requestKey },
      })
      return row ? proposalRecord(row) : null
    },
    listProposals: (scope) => proposalsOf(client, checkedScope(scope)),
    async updateProposal(scope, id, expectedRevision, update) {
      const checked = checkedScope(scope)
      const updated = await client.projectStyleProposal.updateMany({
        where: { ...scopeWhere(checked), id, revision: expectedRevision },
        data: proposalUpdateData(update),
      })
      return updated.count === 1
    },
  }
}

function proposalUpdateData(update: ProposalUpdate): Row {
  return {
    contentJson: update.content,
    historyJson: update.history,
    revision: update.revision,
    editedByUserId: update.editedByUserId,
    updatedAt: new Date(update.updatedAt),
  }
}

function stateOperations(client: ConnectedBusinessClient): Pick<ReferenceStore, 'findState' | 'saveState'> {
  return {
    async findState(scope) {
      const row = await client.projectReferenceState.findFirst({
        where: scopeWhere(checkedScope(scope)),
      })
      return row ? stateRecord(row) : null
    },
    async saveState(record) {
      const checked = checkedScope(record.scope)
      const current = await client.projectReferenceState.findFirst({
        where: scopeWhere(checked),
      })
      const data = stateRow({ ...record, scope: checked })
      if (current === null) {
        const row = await client.projectReferenceState.create({ data })
        return stateRecord(row)
      }
      await client.projectReferenceState.updateMany({
        where: { ...scopeWhere(checked), id: String(current.id) },
        data: stateUpdatable(data),
      })
      const row = await client.projectReferenceState.findFirst({
        where: { ...scopeWhere(checked), id: String(current.id) },
      })
      if (row === null) throw new Error('参考片状态保存失败')
      return stateRecord({ ...row, id: current.id, createdAt: current.createdAt })
    },
  }
}

export async function connectReferenceStore(projectUrl: string): Promise<ReferenceStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    ...analysisOperations(client),
    async replaceVision(record, token) {
      const { count } = await client.projectReferenceAnalysis.updateMany({
        where: {
          ...scopeWhere(checkedScope(record.scope)),
          id: record.id,
          createdByUserId: record.createdByUserId,
          requestKey: record.requestKey,
          bindingKey: record.bindingKey,
          sourceJson: { path: ['visionRun', 'token'], equals: token },
        },
        data: {
          sourceJson: record.source,
          framesJson: record.frames,
          createdAt: new Date(record.createdAt),
        },
      })
      return count === 1
    },
    async visionHistory(scope, userId) {
      const rows = await client.projectReferenceAnalysis.findMany({
        where: {
          ...scopeWhere(checkedScope(scope)),
          createdByUserId: userId,
          id: { startsWith: 'cyref-vis-' },
          NOT: { framesJson: { equals: [] } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 20,
      })
      return rows.map(referenceAnalysisRecord)
    },
    ...proposalOperations(client),
    ...stateOperations(client),
    async disconnect() {
      await client.$disconnect().catch(() => undefined)
    },
  }
}
