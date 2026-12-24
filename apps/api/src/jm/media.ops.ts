import { accessFail } from '../access-policy.js'
import type { JmScope, JmStore } from '../jm-store-types.js'
import { JmError } from './errors.js'
import {
  activeLibrary,
  callerOf,
  requireTask,
  type JmOperationDeps,
  type JmProjectContext,
  type JmScopeContext,
} from './ops-shared.js'
import { assertTransferAllowed } from './policy.js'
import type { JmLibraryAssetRecord, JmMediaRole } from './types.js'
import { readGrantView, type JmReadGrantView } from './views.js'

export type ReadyLibraryMedia = {
  person: JmLibraryAssetRecord
  voice: JmLibraryAssetRecord
}

export async function loadReadyLibraryAssets(
  store: JmStore,
  libraryId: string,
  scope: JmScope,
): Promise<ReadyLibraryMedia> {
  const assets = await store.assetsForLibraries(scope, [libraryId])
  const person = assets.find((asset) => asset.role === 'person')
  const voice = assets.find((asset) => asset.role === 'voice')
  if (!person || !voice) {
    throw new JmError('JM_LIBRARY_NOT_READY', '该素材还缺少人物视频或音色音频')
  }
  return { person, voice }
}

async function issueReadGrant(
  deps: JmOperationDeps,
  context: JmScopeContext,
  versionId: string,
  purpose: 'preview' | 'transfer',
): Promise<JmReadGrantView> {
  const grant = await deps.platform.issueReadGrant(callerOf(context), versionId, purpose)
  const expiresAt = Date.parse(grant.expiresAt)
  const valid =
    grant.versionId === versionId &&
    grant.purpose === purpose &&
    grant.method === 'GET' &&
    grant.url.length > 0 &&
    Number.isFinite(expiresAt)
  if (!valid) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  return readGrantView(grant, purpose)
}

export async function issueLibraryReadGrant(
  deps: JmOperationDeps,
  context: JmScopeContext,
  libraryId: string,
  role: JmMediaRole,
  purpose: 'preview' | 'transfer',
): Promise<JmReadGrantView> {
  const library = await activeLibrary(deps.store, libraryId, context.scope)
  const asset = await deps.store.assetFor(libraryId, role, context.scope)
  if (!asset) throw new JmError('JM_MEDIA_NOT_FOUND', '素材缺少该类型的媒体')
  if (purpose === 'transfer') {
    assertTransferAllowed(library.authorization, deps.now().getTime())
  }
  return issueReadGrant(deps, context, asset.platformVersionId, purpose)
}

export async function issueTaskReadGrant(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  role: JmMediaRole,
  purpose: 'preview' | 'transfer',
): Promise<JmReadGrantView> {
  const task = await requireTask(deps.store, taskId, context.scope)
  const media = (await deps.store.taskMediaFor(task.id, context.scope)).find((entry) => entry.role === role)
  if (!media) throw new JmError('JM_MEDIA_NOT_FOUND', '任务缺少该类型的媒体副本')
  return issueReadGrant(deps, context, media.platformVersionId, purpose)
}
