import { randomBytes, randomUUID } from 'node:crypto'
import { JmError } from './errors.js'
import {
  callerOf,
  releaseQuietly,
  requireReferenceTask,
  type JmOperationDeps,
  type JmProjectContext,
} from './ops-shared.js'
import {
  libraryMediaHolderId,
  type JmAuthorization,
  type JmLibraryAssetRecord,
  type JmLibraryRecord,
  type JmTaskMediaRecord,
  type JmTaskRecord,
} from './types.js'
import { libraryView, taskView, type JmLibraryView, type JmTaskView } from './views.js'

type HeldAsset = { versionId: string; holderId: string }

export type SaveTemplateOutcome = {
  library: JmLibraryRecord
  assets: JmLibraryAssetRecord[]
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
}

export type SaveTemplateView = {
  library: JmLibraryView
  task: JmTaskView
}

function usableMedia(media: readonly JmTaskMediaRecord[]): [JmTaskMediaRecord, JmTaskMediaRecord] {
  const person = media.find((entry) => entry.role === 'person')
  const voice = media.find((entry) => entry.role === 'voice')
  if (!person || !voice) {
    throw new JmError('JM_MATERIAL_REQUIRED', '请先导入人物视频和音色音频', 'jm_rule')
  }
  return [person, voice]
}

async function templateAuthorization(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
): Promise<JmAuthorization> {
  if (task.libraryId !== null) {
    const source = await deps.store.libraryById(task.libraryId, context.scope)
    if (source) return source.authorization
  }
  return { allowedProjects: [context.scope.projectId], externalTransmission: true, validUntil: null }
}

async function acquireTemplateHolds(
  deps: JmOperationDeps,
  context: JmProjectContext,
  libraryId: string,
  media: readonly JmTaskMediaRecord[],
): Promise<HeldAsset[]> {
  const acquired: HeldAsset[] = []
  for (const entry of media) {
    const holderId = libraryMediaHolderId(libraryId, entry.role)
    try {
      await deps.platform.acquireHold(callerOf(context), entry.platformVersionId, holderId)
    } catch (error) {
      for (const held of acquired.reverse()) {
        await releaseQuietly(deps.platform, callerOf(context), held.versionId, held.holderId)
      }
      throw error
    }
    acquired.push({ versionId: entry.platformVersionId, holderId })
  }
  return acquired
}

async function releaseHolds(
  deps: JmOperationDeps,
  context: JmProjectContext,
  held: readonly HeldAsset[],
): Promise<void> {
  for (const entry of [...held].reverse()) {
    await releaseQuietly(deps.platform, callerOf(context), entry.versionId, entry.holderId)
  }
}

export async function saveTaskAsTemplateOp(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: { name: string | null },
): Promise<SaveTemplateView> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  const sourceMedia = await deps.store.taskMediaFor(task.id, context.scope)
  const pair = usableMedia(sourceMedia)
  const name = input.name ?? task.name
  const authorization = await templateAuthorization(deps, context, task)
  const libraryId = `jml_${randomUUID()}`
  const now = deps.now()
  const held = await acquireTemplateHolds(deps, context, libraryId, pair)
  let saved: SaveTemplateOutcome
  try {
    saved = await deps.store.saveTaskAsTemplate({
      taskId: task.id,
      scope: context.scope,
      expectedTaskVersion: task.version,
      library: {
        id: libraryId,
        scope: context.scope,
        name,
        purpose: task.kind,
        authorization,
        createdByUserId: context.userId,
        now,
      },
      materialRevision: randomBytes(8).toString('hex'),
      assets: pair.map((entry) => ({
        id: `jma_${randomUUID()}`,
        role: entry.role,
        fileName: entry.fileName,
        contentType: entry.contentType,
        byteSize: entry.byteSize,
        sha256: entry.sha256,
        platformVersionId: entry.platformVersionId,
      })),
      now,
    })
  } catch (error) {
    await releaseHolds(deps, context, held)
    throw error
  }
  return {
    library: libraryView(saved.library, saved.assets),
    task: taskView(saved.task, saved.media),
  }
}
