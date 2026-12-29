import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  copyRecord,
  copyRow,
  renderRecord,
  renderRow,
  taskRecord,
  taskRow,
  versionRecord,
  versionRow,
} from './records.ts'
import type {
  ScriptVideoCopyRecord,
  ScriptVideoOwnerScope,
  ScriptVideoRenderRecord,
  ScriptVideoTaskRecord,
  ScriptVideoVersionRecord,
} from './types.ts'

type Row = Record<string, unknown>

type CopyVersionUpdate = {
  scope: ScriptVideoOwnerScope
  copyId: string
  expectedVersion: number
  copy: ScriptVideoCopyRecord
  version: ScriptVideoVersionRecord
}

type TaskExpectation = Pick<ScriptVideoTaskRecord, 'status' | 'attempt'> & {
  result?: ScriptVideoTaskRecord['result']
}

export type TaskPatch = {
  status: ScriptVideoTaskRecord['status']
  attempt?: number
  profileKey?: string
  requestKey?: string
  invocationId?: string | null
  result?: ScriptVideoTaskRecord['result']
  errorCode?: string | null
  errorMessage?: string | null
}

type RenderPatch = Partial<
  Pick<
    ScriptVideoRenderRecord,
    | 'status'
    | 'attempt'
    | 'recipeDigest'
    | 'outputVersionId'
    | 'outputSha256'
    | 'outputBytes'
    | 'fileName'
    | 'manifest'
    | 'archiveId'
    | 'errorCode'
    | 'errorMessage'
  >
>

export type ScriptVideoStore = {
  createCopyWithVersion(copy: ScriptVideoCopyRecord, version: ScriptVideoVersionRecord): Promise<void>
  findCopy(scope: ScriptVideoOwnerScope, copyId: string): Promise<ScriptVideoCopyRecord | null>
  findCopyByRequestKey(
    scope: ScriptVideoOwnerScope,
    requestKey: string,
  ): Promise<ScriptVideoCopyRecord | null>
  listCopies(scope: ScriptVideoOwnerScope): Promise<ScriptVideoCopyRecord[]>
  listVersions(scope: ScriptVideoOwnerScope, copyId: string): Promise<ScriptVideoVersionRecord[]>
  findVersion(
    scope: ScriptVideoOwnerScope,
    copyId: string,
    version: number,
  ): Promise<ScriptVideoVersionRecord | null>
  updateCopyWithVersion(input: CopyVersionUpdate): Promise<ScriptVideoCopyRecord | null>
  listTasks(scope: ScriptVideoOwnerScope, copyId: string, version: number): Promise<ScriptVideoTaskRecord[]>
  findTask(
    scope: ScriptVideoOwnerScope,
    copyId: string,
    version: number,
    kind: ScriptVideoTaskRecord['kind'],
    itemKey: string,
  ): Promise<ScriptVideoTaskRecord | null>
  createTask(record: ScriptVideoTaskRecord): Promise<ScriptVideoTaskRecord>
  updateTask(
    scope: ScriptVideoOwnerScope,
    taskId: string,
    patch: TaskPatch,
    expected: TaskExpectation,
  ): Promise<ScriptVideoTaskRecord | null>
  listRenders(scope: ScriptVideoOwnerScope, copyId: string): Promise<ScriptVideoRenderRecord[]>
  findRender(
    scope: ScriptVideoOwnerScope,
    copyId: string,
    renderId: string,
  ): Promise<ScriptVideoRenderRecord | null>
  findRenderByRequestKey(
    scope: ScriptVideoOwnerScope,
    copyId: string,
    requestKey: string,
  ): Promise<ScriptVideoRenderRecord | null>
  createRender(record: ScriptVideoRenderRecord): Promise<ScriptVideoRenderRecord>
  updateRender(
    scope: ScriptVideoOwnerScope,
    renderId: string,
    patch: RenderPatch,
  ): Promise<ScriptVideoRenderRecord>
  disconnect(): Promise<void>
}

function checkedScope(scope: ScriptVideoOwnerScope): ScriptVideoOwnerScope {
  if (
    scope.workbench !== 'ic' ||
    scope.workspaceId.length === 0 ||
    scope.ownerNamespace.length === 0 ||
    scope.projectId.length === 0 ||
    scope.ownerUserId.length === 0
  ) {
    throw new Error('脚本视频数据范围无效')
  }
  return scope
}

function scopeWhere(scope: ScriptVideoOwnerScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
    ownerUserId: scope.ownerUserId,
  }
}

async function tasksOf(
  client: ConnectedBusinessClient,
  scope: ScriptVideoOwnerScope,
  copyId: string,
  version: number,
): Promise<ScriptVideoTaskRecord[]> {
  const rows: Row[] = await client.scriptVideoTask.findMany({
    where: { ...scopeWhere(scope), copyId, version },
  })
  // itemKey 是从 1 开始、至少两位的行号。按数字排，避免 100 排在 99 前或同毫秒任务按随机 ID 排序。
  return rows
    .map(taskRecord)
    .sort(
      (a, b) =>
        Number(a.itemKey) - Number(b.itemKey) || Number(a.kind === 'video') - Number(b.kind === 'video'),
    )
}

type TaskKey = {
  copyId: string
  version: number
  kind: ScriptVideoTaskRecord['kind']
  itemKey: string
}

async function findTaskIn(
  client: ConnectedBusinessClient,
  scope: ScriptVideoOwnerScope,
  key: TaskKey,
): Promise<ScriptVideoTaskRecord | null> {
  const row: Row | null = await client.scriptVideoTask.findFirst({
    where: { ...scopeWhere(scope), ...key },
  })
  return row ? taskRecord(row) : null
}

async function rendersOf(
  client: ConnectedBusinessClient,
  scope: ScriptVideoOwnerScope,
  copyId: string,
  renderId?: string,
): Promise<ScriptVideoRenderRecord[]> {
  const rows: Row[] = await client.scriptVideoRender.findMany({
    where: { ...scopeWhere(scope), copyId, ...(renderId === undefined ? {} : { id: renderId }) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(renderRecord)
}

async function copyIn(
  client: BusinessModels,
  scope: ScriptVideoOwnerScope,
  copyId: string,
): Promise<ScriptVideoCopyRecord | null> {
  const row: Row | null = await client.scriptVideoCopy.findFirst({
    where: { ...scopeWhere(scope), id: copyId },
  })
  return row ? copyRecord(row) : null
}

async function updateCopyVersion(
  client: ConnectedBusinessClient,
  input: CopyVersionUpdate,
): Promise<ScriptVideoCopyRecord | null> {
  const scope = checkedScope(input.scope)
  return client.$transaction(async (tx) => {
    const updated = await tx.scriptVideoCopy.updateMany({
      where: { ...scopeWhere(scope), id: input.copyId, latestVersion: input.expectedVersion },
      data: {
        latestVersion: input.version.version,
        name: input.version.name,
        updatedAt: new Date(input.version.createdAt),
      },
    })
    if (updated.count === 0) return null
    await tx.scriptVideoVersion.create({ data: versionRow(input.version) })
    return copyIn(tx, scope, input.copyId)
  })
}

async function updateTaskIn(
  client: ConnectedBusinessClient,
  scope: ScriptVideoOwnerScope,
  taskId: string,
  patch: TaskPatch,
  expected: TaskExpectation,
): Promise<ScriptVideoTaskRecord | null> {
  const data: Row = { updatedAt: new Date() }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    data[key === 'result' ? 'resultJson' : key] = value
  }
  return client.$transaction(async (tx) => {
    const where = { ...scopeWhere(scope), id: taskId }
    const updated = await tx.scriptVideoTask.updateMany({
      where: {
        ...where,
        status: expected.status,
        attempt: expected.attempt,
        ...(expected.result ? { resultJson: { equals: expected.result } } : {}),
      },
      data,
    })
    if (updated.count === 0) return null
    const row: Row | null = await tx.scriptVideoTask.findFirst({ where })
    if (!row) throw new Error('脚本视频任务不存在')
    return taskRecord(row)
  })
}

async function updateRenderIn(
  client: ConnectedBusinessClient,
  scope: ScriptVideoOwnerScope,
  renderId: string,
  patch: RenderPatch,
): Promise<ScriptVideoRenderRecord> {
  const data: Row = { updatedAt: new Date() }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    data[key === 'manifest' ? 'manifestJson' : key] =
      key === 'outputBytes' && typeof value === 'number' ? BigInt(value) : value
  }
  const updated = await client.scriptVideoRender.updateMany({
    where: { ...scopeWhere(scope), id: renderId },
    data,
  })
  if (updated.count === 0) throw new Error('脚本视频渲染记录不存在')
  const row: Row | null = await client.scriptVideoRender.findFirst({
    where: { ...scopeWhere(scope), id: renderId },
  })
  if (!row) throw new Error('脚本视频渲染记录不存在')
  return renderRecord(row)
}

async function createCopyWithVersionIn(
  client: ConnectedBusinessClient,
  copy: ScriptVideoCopyRecord,
  version: ScriptVideoVersionRecord,
): Promise<void> {
  const copyScope = checkedScope(copy.scope)
  const versionScope = checkedScope(version.scope)
  await client.$transaction(async (tx) => {
    await tx.scriptVideoCopy.create({ data: copyRow({ ...copy, scope: copyScope }) })
    await tx.scriptVideoVersion.create({
      data: versionRow({ ...version, scope: versionScope }),
    })
  })
}

async function listCopiesIn(
  client: ConnectedBusinessClient,
  scope: ScriptVideoOwnerScope,
): Promise<ScriptVideoCopyRecord[]> {
  const rows: Row[] = await client.scriptVideoCopy.findMany({
    where: scopeWhere(scope),
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
  })
  return rows.map(copyRecord)
}

async function listVersionsIn(
  client: ConnectedBusinessClient,
  scope: ScriptVideoOwnerScope,
  copyId: string,
): Promise<ScriptVideoVersionRecord[]> {
  const rows: Row[] = await client.scriptVideoVersion.findMany({
    where: { ...scopeWhere(scope), copyId },
    orderBy: [{ version: 'asc' }],
  })
  return rows.map(versionRecord)
}

async function findVersionIn(
  client: ConnectedBusinessClient,
  scope: ScriptVideoOwnerScope,
  copyId: string,
  version: number,
): Promise<ScriptVideoVersionRecord | null> {
  const row: Row | null = await client.scriptVideoVersion.findFirst({
    where: { ...scopeWhere(scope), copyId, version },
  })
  return row ? versionRecord(row) : null
}

async function createTaskIn(
  client: ConnectedBusinessClient,
  record: ScriptVideoTaskRecord,
): Promise<ScriptVideoTaskRecord> {
  const row: Row = await client.scriptVideoTask.create({
    data: taskRow({ ...record, scope: checkedScope(record.scope) }),
  })
  return taskRecord(row)
}

async function findRenderByRequestKeyIn(
  client: ConnectedBusinessClient,
  scope: ScriptVideoOwnerScope,
  copyId: string,
  requestKey: string,
): Promise<ScriptVideoRenderRecord | null> {
  const row: Row | null = await client.scriptVideoRender.findFirst({
    where: { ...scopeWhere(scope), copyId, requestKey },
  })
  return row ? renderRecord(row) : null
}

async function createRenderIn(
  client: ConnectedBusinessClient,
  record: ScriptVideoRenderRecord,
): Promise<ScriptVideoRenderRecord> {
  const row: Row = await client.scriptVideoRender.create({
    data: renderRow({ ...record, scope: checkedScope(record.scope) }),
  })
  return renderRecord(row)
}

export async function connectScriptVideoStore(projectUrl: string): Promise<ScriptVideoStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    createCopyWithVersion: (copy, version) => createCopyWithVersionIn(client, copy, version),
    findCopy: (scope, copyId) => copyIn(client, checkedScope(scope), copyId),
    findCopyByRequestKey: async (scope, requestKey) => {
      const row: Row | null = await client.scriptVideoCopy.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), requestKey },
      })
      return row ? copyRecord(row) : null
    },
    listCopies: (scope) => listCopiesIn(client, checkedScope(scope)),
    listVersions: (scope, copyId) => listVersionsIn(client, checkedScope(scope), copyId),
    findVersion: (scope, copyId, version) => findVersionIn(client, checkedScope(scope), copyId, version),
    updateCopyWithVersion: (input) =>
      updateCopyVersion(client, { ...input, scope: checkedScope(input.scope) }),
    listTasks: (scope, copyId, version) => tasksOf(client, checkedScope(scope), copyId, version),
    findTask: (scope, copyId, version, kind, itemKey) =>
      findTaskIn(client, checkedScope(scope), { copyId, version, kind, itemKey }),
    createTask: (record) => createTaskIn(client, record),
    updateTask: (scope, taskId, patch, expected) =>
      updateTaskIn(client, checkedScope(scope), taskId, patch, expected),
    listRenders: (scope, copyId) => rendersOf(client, checkedScope(scope), copyId),
    findRender: async (scope, copyId, renderId) => {
      const rows = await rendersOf(client, checkedScope(scope), copyId, renderId)
      return rows[0] ?? null
    },
    findRenderByRequestKey: (scope, copyId, requestKey) =>
      findRenderByRequestKeyIn(client, checkedScope(scope), copyId, requestKey),
    createRender: (record) => createRenderIn(client, record),
    updateRender: (scope, renderId, patch) => updateRenderIn(client, checkedScope(scope), renderId, patch),
    disconnect: async () => {
      await client.$disconnect()
    },
  }
}
