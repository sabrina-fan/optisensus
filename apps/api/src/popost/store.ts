import { PopostError } from './errors.ts'
import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import { projectRecord, projectRow, renderRecord, renderRow, versionRecord, versionRow } from './records.ts'
import type {
  PopostOwnerScope,
  PopostProjectRecord,
  PopostRenderRecord,
  PopostVersionRecord,
} from './types.ts'

type Row = Record<string, unknown>

type ProjectVersionCreate = {
  project: PopostProjectRecord
  version: PopostVersionRecord
}

type ProjectVersionUpdate = {
  scope: PopostOwnerScope
  popostId: string
  expectedVersion: number
  project: PopostProjectRecord
  version: PopostVersionRecord
}

type RenderPatch = Partial<
  Pick<
    PopostRenderRecord,
    | 'status'
    | 'attempt'
    | 'manifest'
    | 'outputVersionId'
    | 'outputSha256'
    | 'outputBytes'
    | 'fileName'
    | 'contentType'
    | 'errorCode'
    | 'errorMessage'
  >
>

export type PopostStore = {
  createProjectWithVersion(project: PopostProjectRecord, version: PopostVersionRecord): Promise<void>
  findProject(scope: PopostOwnerScope, popostId: string): Promise<PopostProjectRecord | null>
  findProjectByRequestKey(scope: PopostOwnerScope, requestKey: string): Promise<PopostProjectRecord | null>
  listProjects(scope: PopostOwnerScope): Promise<PopostProjectRecord[]>
  listVersions(scope: PopostOwnerScope, popostId: string): Promise<PopostVersionRecord[]>
  findVersion(scope: PopostOwnerScope, popostId: string, version: number): Promise<PopostVersionRecord | null>
  updateProjectWithVersion(input: ProjectVersionUpdate): Promise<PopostProjectRecord | null>
  latestPreview(scope: PopostOwnerScope): Promise<
    | {
        versionId: string
        byteSize: number
        sha256: string
        contentType: string
      }
    | undefined
  >
  listRenders(scope: PopostOwnerScope, popostId: string): Promise<PopostRenderRecord[]>
  findRender(scope: PopostOwnerScope, popostId: string, renderId: string): Promise<PopostRenderRecord | null>
  findRenderByRequestKey(
    scope: PopostOwnerScope,
    popostId: string,
    requestKey: string,
  ): Promise<PopostRenderRecord | null>
  createRender(record: PopostRenderRecord): Promise<PopostRenderRecord>
  updateRender(scope: PopostOwnerScope, renderId: string, patch: RenderPatch): Promise<PopostRenderRecord>
  disconnect(): Promise<void>
}

function checkedScope(scope: PopostOwnerScope): PopostOwnerScope {
  if (
    scope.workbench !== 'ic' ||
    scope.workspaceId.length === 0 ||
    scope.ownerNamespace.length === 0 ||
    scope.projectId.length === 0 ||
    scope.ownerUserId.length === 0
  ) {
    throw new Error('场景数据范围无效')
  }
  return scope
}

function scopeWhere(scope: PopostOwnerScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
    ownerUserId: scope.ownerUserId,
  }
}

async function projectIn(
  client: BusinessModels,
  scope: PopostOwnerScope,
  popostId: string,
): Promise<PopostProjectRecord | null> {
  const row: Row | null = await client.popostProject.findFirst({
    where: { ...scopeWhere(scope), id: popostId },
  })
  return row ? projectRecord(row) : null
}

async function createProjectIn(client: ConnectedBusinessClient, input: ProjectVersionCreate): Promise<void> {
  const projectScope = checkedScope(input.project.scope)
  const versionScope = checkedScope(input.version.scope)
  await client.$transaction(async (tx) => {
    await tx.popostProject.create({ data: projectRow({ ...input.project, scope: projectScope }) })
    await tx.popostVersion.create({ data: versionRow({ ...input.version, scope: versionScope }) })
  })
}

async function updateProjectIn(
  client: ConnectedBusinessClient,
  input: ProjectVersionUpdate,
): Promise<PopostProjectRecord | null> {
  const scope = checkedScope(input.scope)
  return client.$transaction(async (tx) => {
    const updated = await tx.popostProject.updateMany({
      where: { ...scopeWhere(scope), id: input.popostId, latestVersion: input.expectedVersion },
      data: {
        latestVersion: input.version.version,
        name: input.version.name,
        updatedAt: new Date(input.version.createdAt),
      },
    })
    if (updated.count === 0) return null
    await tx.popostVersion.create({ data: versionRow(input.version) })
    return projectIn(tx, scope, input.popostId)
  })
}

async function listVersionsIn(
  client: ConnectedBusinessClient,
  scope: PopostOwnerScope,
  popostId: string,
): Promise<PopostVersionRecord[]> {
  const rows: Row[] = await client.popostVersion.findMany({
    where: { ...scopeWhere(scope), popostId },
    orderBy: [{ version: 'asc' }],
  })
  return rows.map(versionRecord)
}

async function findVersionIn(
  client: ConnectedBusinessClient,
  scope: PopostOwnerScope,
  popostId: string,
  version: number,
): Promise<PopostVersionRecord | null> {
  const row: Row | null = await client.popostVersion.findFirst({
    where: { ...scopeWhere(scope), popostId, version },
  })
  return row ? versionRecord(row) : null
}

async function listRendersIn(
  client: ConnectedBusinessClient,
  scope: PopostOwnerScope,
  popostId: string,
): Promise<PopostRenderRecord[]> {
  const rows: Row[] = await client.popostRender.findMany({
    where: { ...scopeWhere(scope), popostId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(renderRecord)
}

async function findRenderIn(
  client: BusinessModels,
  scope: PopostOwnerScope,
  popostId: string,
  renderId: string,
): Promise<PopostRenderRecord | null> {
  const row: Row | null = await client.popostRender.findFirst({
    where: { ...scopeWhere(scope), popostId, id: renderId },
  })
  return row ? renderRecord(row) : null
}

async function findRenderByRequestKeyIn(
  client: BusinessModels,
  scope: PopostOwnerScope,
  popostId: string,
  requestKey: string,
): Promise<PopostRenderRecord | null> {
  const row: Row | null = await client.popostRender.findFirst({
    where: { ...scopeWhere(scope), popostId, requestKey },
  })
  return row ? renderRecord(row) : null
}

async function createRenderIn(
  client: BusinessModels,
  record: PopostRenderRecord,
): Promise<PopostRenderRecord> {
  const row: Row = await client.popostRender.create({
    data: renderRow({ ...record, scope: checkedScope(record.scope) }),
  })
  return renderRecord(row)
}

function patchColumns(patch: RenderPatch): Row {
  const data: Row = {}
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (key === 'manifest') data.manifestJson = value
    else if (key === 'outputBytes' && typeof value === 'number') data.outputBytes = BigInt(value)
    else data[key] = value
  }
  return data
}

async function updateRenderIn(
  client: BusinessModels,
  scope: PopostOwnerScope,
  renderId: string,
  patch: RenderPatch,
): Promise<PopostRenderRecord> {
  const data = { ...patchColumns(patch), updatedAt: new Date() }
  const retry = patch.attempt === undefined ? {} : { status: 'failed', attempt: patch.attempt - 1 }
  const updated = await client.popostRender.updateMany({
    where: { ...scopeWhere(scope), id: renderId, ...retry },
    data,
  })
  if (updated.count === 0) throw new PopostError('POPOST_RENDER_NOT_RETRYABLE', '渲染记录已变更')
  const row: Row | null = await client.popostRender.findFirst({
    where: { ...scopeWhere(scope), id: renderId },
  })
  if (!row) throw new Error('场景渲染记录不存在')
  return renderRecord(row)
}

export async function connectPopostStore(projectUrl: string): Promise<PopostStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    createProjectWithVersion: (project, version) => createProjectIn(client, { project, version }),
    findProject: (scope, popostId) => projectIn(client, checkedScope(scope), popostId),
    findProjectByRequestKey: async (scope, requestKey) => {
      const row: Row | null = await client.popostProject.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), requestKey },
      })
      return row ? projectRecord(row) : null
    },
    listProjects: async (scope) => {
      const rows: Row[] = await client.popostProject.findMany({
        where: scopeWhere(checkedScope(scope)),
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      })
      return rows.map(projectRecord)
    },
    listVersions: (scope, popostId) => listVersionsIn(client, checkedScope(scope), popostId),
    findVersion: (scope, popostId, version) => findVersionIn(client, checkedScope(scope), popostId, version),
    updateProjectWithVersion: (input) =>
      updateProjectIn(client, { ...input, scope: checkedScope(input.scope) }),
    latestPreview: async (scope) => {
      const row = await client.popostRender.findFirst({
        where: {
          ...scopeWhere(checkedScope(scope)),
          status: 'succeeded',
          kind: 'preview',
          contentType: 'image/jpeg',
          outputVersionId: { not: null },
          outputSha256: { not: null },
          outputBytes: { gt: 0 },
        },
        select: { outputVersionId: true, outputSha256: true, outputBytes: true },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      })
      if (!row || typeof row.outputVersionId !== 'string' || typeof row.outputSha256 !== 'string')
        return undefined
      return {
        versionId: row.outputVersionId,
        sha256: row.outputSha256,
        byteSize: Number(row.outputBytes),
        contentType: 'image/jpeg',
      }
    },
    listRenders: (scope, popostId) => listRendersIn(client, checkedScope(scope), popostId),
    findRender: (scope, popostId, renderId) => findRenderIn(client, checkedScope(scope), popostId, renderId),
    findRenderByRequestKey: (scope, popostId, requestKey) =>
      findRenderByRequestKeyIn(client, checkedScope(scope), popostId, requestKey),
    createRender: (record) => createRenderIn(client, record),
    updateRender: (scope, renderId, patch) => updateRenderIn(client, checkedScope(scope), renderId, patch),
    disconnect: async () => {
      await client.$disconnect()
    },
  }
}
