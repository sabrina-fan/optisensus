import { accessFail, isIdentifier } from '../access-policy.js'
import type { AssetStore } from '../asset-store.js'
import type { ModelGatewayClient } from '../model-gateway.client.js'
import type { PlatformMediaClient } from '../mp-003-client.js'
import type { PlatformContext } from '../mp-003-contract.js'
import type { SpeechGatewayClient } from '../speech-gateway.client.js'
import type { PlatformAssetsClient, PlatformCaller } from '../platform-assets.client.js'
import type { JmProjectScope, JmScope, JmStore } from '../jm-store-types.js'
import type { TaskStore } from '../task-store.js'
import { JmError } from './errors.js'
import { isMediaRole } from './policy.js'
import type { JmLibraryRecord, JmMediaRole, JmTaskRecord } from './types.js'
import { libraryView, type JmLibraryView } from './views.js'

export type JmScopeContext = { userId: string; scope: JmScope }
export type JmProjectContext = { userId: string; scope: JmProjectScope }

export type JmFinalArchiveItem = {
  itemKey: string
  kind: 'final'
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  versionId: string
}

export type JmFinalArchiveRequest = {
  userId: string
  scope: JmProjectScope
  archiveKey: string
  archiveDate: string
  item: JmFinalArchiveItem
}

export type JmFinalArchiveResult = {
  archiveId: string
  itemId: string
  archiveKey: string
  archiveDate: string
  status: 'archiving' | 'partial_failure' | 'complete'
  manifestSha256: string | null
}

export type JmOperationDeps = {
  store: JmStore
  platform: PlatformAssetsClient
  media: PlatformMediaClient
  mediaContextFor: (context: JmScopeContext) => PlatformContext
  tenantId: string
  models: ModelGatewayClient
  speech: SpeechGatewayClient
  assets: () => Promise<AssetStore>
  archiveFinal: (input: JmFinalArchiveRequest) => Promise<JmFinalArchiveResult>
  budget: () => Promise<TaskStore>
  traceId: string
  now: () => Date
}

export function callerOf(context: JmScopeContext): PlatformCaller {
  return { ownerNamespace: context.scope.ownerNamespace, actorId: context.userId }
}

export function requireMediaRole(value: string): JmMediaRole {
  if (!isMediaRole(value)) {
    throw new JmError('INVALID_JM_INPUT', '请求参数不合法', 'invalid_jm_input')
  }
  return value
}

export async function activeLibrary(
  store: JmStore,
  libraryId: string,
  scope: JmScope,
): Promise<JmLibraryRecord> {
  const library = isIdentifier(libraryId) ? await store.libraryById(libraryId, scope) : null
  if (!library) throw new JmError('JM_LIBRARY_NOT_FOUND', '素材不存在或无权访问')
  if (library.status !== 'active') throw new JmError('JM_LIBRARY_DELETED', '素材已移入回收站')
  return library
}

export async function requireTask(
  store: JmStore,
  taskId: string,
  scope: JmProjectScope,
): Promise<JmTaskRecord> {
  const task = isIdentifier(taskId) ? await store.taskById(taskId, scope) : null
  if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
  return task
}

export async function requireReferenceTask(
  store: JmStore,
  taskId: string,
  scope: JmProjectScope,
): Promise<JmTaskRecord> {
  const task = isIdentifier(taskId) ? await store.taskById(taskId, scope) : null
  if (task) return task
  if (isIdentifier(taskId)) {
    const other = await store.taskByIdInWorkspace(taskId, {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
    })
    if (other) accessFail('PROJECT_FORBIDDEN', '项目不存在或无权访问', 403, 'project_not_in_scope')
  }
  throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
}

export async function libraryViewOf(
  store: JmStore,
  library: JmLibraryRecord,
  scope: JmScope,
): Promise<JmLibraryView> {
  const assets = await store.assetsForLibraries(scope, [library.id])
  return libraryView(library, assets)
}

export async function releaseQuietly(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  versionId: string,
  holderId: string,
): Promise<void> {
  await platform.releaseHold(caller, versionId, holderId).catch(() => undefined)
}
