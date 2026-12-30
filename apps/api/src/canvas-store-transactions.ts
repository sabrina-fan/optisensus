import {
  type BusinessModels,
  type BusinessTransaction,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import { CanvasError, documentForSave, type CanvasProject, type CanvasScope } from './canvas/index.js'
import { parseExpectedVersion, parseProjectId } from './canvas/scope.js'
import { projectView, scopeWhere, versionField, type Row } from './canvas-store-records.js'

export type CanvasSaveDocumentInput = {
  scope: CanvasScope
  projectId: unknown
  expectedVersion: unknown
  document: unknown
}

export type OnSaved = (tx: Pick<BusinessTransaction, '$queryRaw'>) => Promise<void>

type CanvasLockedDocumentSave = {
  current: CanvasProject
  persist(document: unknown): Promise<CanvasProject>
  runInTransaction<T>(run: (transaction: BusinessTransaction) => Promise<T>): Promise<T>
}

export type CanvasLockedSaveHooks<State> = {
  state: State
  run(locked: CanvasLockedDocumentSave, state: State): Promise<CanvasProject>
  abort?(state: State): Promise<void>
}

type TransactionOptions = { maxWait?: number; timeout?: number }
type PrepareUpdate = (existing: Row) => Row | Promise<Row>
type UpdateTarget = { scope: CanvasScope; projectId: string; expectedVersion: number }

function transactionWithOptions<T>(
  canvasClient: ConnectedBusinessClient,
  run: (transaction: BusinessTransaction) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  const transaction = canvasClient.$transaction.bind(canvasClient) as unknown as (
    callback: (transaction: BusinessTransaction) => Promise<T>,
    transactionOptions?: TransactionOptions,
  ) => Promise<T>
  return transaction(run, options)
}

export async function lockActiveRow(
  transaction: BusinessTransaction,
  scope: CanvasScope,
  projectId: string,
): Promise<void> {
  const [locked] = await transaction.$queryRaw<{ column1: boolean | null }[]>`
    VALUES (business.lock_canvas_project(${JSON.stringify({
      canvasId: projectId,
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
    })}::jsonb))
  `
  if (locked?.column1 !== true) {
    throw new CanvasError('CANVAS_PROJECT_NOT_FOUND', '画布项目不存在')
  }
}

export async function activeRow(
  canvasClient: BusinessModels,
  scope: CanvasScope,
  projectId: string,
): Promise<Row> {
  const row = await canvasClient.canvasProject.findFirst({
    where: { id: projectId, ...scopeWhere(scope), status: 'active' },
  })
  if (!row) throw new CanvasError('CANVAS_PROJECT_NOT_FOUND', '画布项目不存在')
  return row
}

export async function updateActiveRow(
  canvasClient: ConnectedBusinessClient,
  { scope, projectId, expectedVersion }: UpdateTarget,
  prepare: PrepareUpdate,
  onSaved?: (transaction: BusinessTransaction) => Promise<void>,
): Promise<Row> {
  return canvasClient.$transaction(async (transaction) => {
    await lockActiveRow(transaction, scope, projectId)
    const existing = await activeRow(transaction, scope, projectId)
    if (versionField(existing) !== expectedVersion) {
      throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
    }
    const data = await prepare(existing)
    const updated = await transaction.canvasProject.updateMany({
      where: { id: projectId, ...scopeWhere(scope), status: 'active', version: expectedVersion },
      data,
    })
    if (updated.count === 0) {
      await activeRow(transaction, scope, projectId)
      throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
    }
    await onSaved?.(transaction)
    return { ...existing, ...data }
  })
}

export async function saveCanvasDocumentLocked<State>(
  canvasClient: ConnectedBusinessClient,
  input: CanvasSaveDocumentInput,
  hooks: CanvasLockedSaveHooks<State>,
): Promise<CanvasProject> {
  const scope = input.scope
  const projectId = parseProjectId(input.projectId)
  const expectedVersion = parseExpectedVersion(input.expectedVersion)
  try {
    return await transactionWithOptions(
      canvasClient,
      async (transaction) => {
        await lockActiveRow(transaction, scope, projectId)
        const row = await activeRow(transaction, scope, projectId)
        const current = projectView(row)
        const locked: CanvasLockedDocumentSave = {
          current,
          runInTransaction: (run) => run(transaction),
          async persist(document) {
            if (versionField(row) !== expectedVersion) {
              throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
            }
            const next = documentForSave(current.document, document)
            const now = new Date()
            const updated = await transaction.canvasProject.updateMany({
              where: { id: projectId, ...scopeWhere(scope), status: 'active', version: expectedVersion },
              data: { document: next, version: expectedVersion + 1, updatedAt: now },
            })
            if (updated.count !== 1) {
              throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
            }
            return projectView({ ...row, document: next, version: expectedVersion + 1, updatedAt: now })
          },
        }
        return hooks.run(locked, hooks.state)
      },
      { maxWait: 10_000, timeout: 30_000 },
    )
  } catch (error) {
    if (hooks.abort) {
      try {
        await hooks.abort(hooks.state)
      } catch {
        // 保留原始保存失败，补偿 outbox 仍由既有对账流程处理。
      }
    }
    throw error
  }
}
