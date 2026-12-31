import { AssetStoreConflictError } from './asset-store-tx.ts'
import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { CanvasError, parseCanvasPackage, type CanvasDocument, type CanvasProject } from './canvas/index.ts'
import { manifestMedia, rejectManifest, type ManifestContext } from './canvas-manifest-media.ts'
import type { ImportCanvasPackagePayload } from './canvas-http-policy.ts'
import type { ImportReusedReferenceInput } from './asset-store-import.ts'
import type { AuthorizedWorkbenchScope } from './workbench-access.service.ts'

type Input = Omit<ManifestContext, 'project' | 'projectId' | 'assets' | 'platform'> & {
  assets: () => Promise<ManifestContext['assets']>
  platform: () => ManifestContext['platform']
  reauthorize: () => Promise<AuthorizedWorkbenchScope>
}

function comparable(document: CanvasDocument) {
  const copy = structuredClone(document)
  for (const node of copy.nodes) {
    for (const ref of [node.metadata.assetReference, node.metadata.sourceAssetReference]) {
      if (ref && typeof ref === 'object' && !Array.isArray(ref)) delete ref.referenceId
    }
  }
  return copy
}

async function receipt(ctx: ManifestContext) {
  const { workspaceId, ownerNamespace, workbench } = ctx.scope
  try {
    const item = await ctx.store.open({
      scope: { workspaceId, ownerNamespace, workbench },
      projectId: ctx.projectId,
    })
    if (
      item.version !== 1 ||
      item.name !== ctx.project.name ||
      !isDeepStrictEqual(comparable(item.document), comparable(ctx.project.document))
    )
      throw new CanvasError('CANVAS_VERSION_CONFLICT', '请核对列表中的副本')
    return [item]
  } catch (error) {
    if (error instanceof CanvasError && error.code === 'CANVAS_PROJECT_NOT_FOUND') return
    throw error
  }
}

async function rollback(ctx: ManifestContext, rows: ImportReusedReferenceInput[]) {
  const { workspaceId, ownerNamespace, userId } = ctx.scope
  if (!rows.length) return
  await ctx.assets.deleteImportedAssets({
    workspaceId,
    ownerNamespace,
    referenceIds: rows.map((r) => r.referenceId),
    assetIds: [],
    linkIds: [],
  })
  for (const { platformVersionId, holderId } of rows) {
    try {
      await ctx.platform.releaseHold({ ownerNamespace, actorId: userId }, platformVersionId, holderId)
    } catch {
      await ctx.assets.enqueueReleaseOutbox({
        id: 'out_' + randomUUID(),
        workspaceId,
        ownerNamespace,
        platformVersionId,
        holderId,
      })
    }
  }
}

async function verifyScope(ctx: ManifestContext, reauthorize: Input['reauthorize']) {
  const { workspaceId, ownerNamespace, workbench, userId } = ctx.scope
  const scope = { workspaceId, ownerNamespace, workbench }
  const current = await reauthorize()
  if (
    !current.canWrite ||
    current.userId !== userId ||
    current.ownerNamespace !== ownerNamespace ||
    current.workspaceId !== workspaceId ||
    current.workbench !== workbench
  )
    rejectManifest('画布权限已变化')
  if (ctx.sourceVersion !== undefined) {
    const source = await ctx.store.open({ scope, projectId: ctx.project.sourceId })
    if (ctx.sourceVersion !== source.version) rejectManifest('源画布已变化，请重新导出')
  }
}

async function commit(ctx: ManifestContext, reauthorize: Input['reauthorize']) {
  const { workspaceId, ownerNamespace, workbench, userId } = ctx.scope
  const scope = { workspaceId, ownerNamespace, workbench }
  const rows = await manifestMedia(ctx)
  const acquired: ImportReusedReferenceInput[] = []
  let creating = false
  try {
    for (const row of rows.values()) {
      acquired.push(row)
      await ctx.platform.acquireHold({ ownerNamespace, actorId: userId }, row.platformVersionId, row.holderId)
    }
    if (acquired.length) await ctx.assets.registerImportedAssets({ assets: [], reusedReferences: acquired })
    await verifyScope(ctx, reauthorize)
    creating = true
    return await ctx.store.importArchive({ scope, projects: [{ id: ctx.projectId, project: ctx.project }] })
  } catch (error) {
    // 写入回执中断时先读回，避免释放已经提交的副本持有。
    if (creating && !(error instanceof CanvasError)) {
      const existing = await receipt(ctx)
      if (existing) return existing
    }
    await rollback(ctx, acquired)
    if (error instanceof AssetStoreConflictError) {
      const existing = await receipt(ctx)
      if (existing) return existing
      throw new CanvasError('CANVAS_VERSION_CONFLICT', '请核对列表中的副本')
    }
    throw error
  }
}

const running = new Map<string, Promise<CanvasProject[]>>()

export async function importManifest(input: ImportCanvasPackagePayload, deps: Input) {
  const { workspaceId, ownerNamespace, workbench, userId } = deps.scope
  const scope = { workspaceId, ownerNamespace, workbench }
  if (input.requestId === undefined)
    return deps.store.importPackage({ scope, package: input.package, mediaDigests: input.mediaDigests })
  if (
    typeof input.requestId !== 'string' ||
    !/^[-a-zA-Z0-9_]{1,100}$/u.test(input.requestId) ||
    input.mediaDigests !== undefined
  )
    return rejectManifest('请核对清单请求编号与原始摘要')
  const projects = parseCanvasPackage(input.package)
  if (projects.length !== 1) return rejectManifest('请选择一张画布')
  const projectId =
    'prj_' +
    createHash('sha256')
      .update(JSON.stringify([scope, userId, input.requestId]))
      .digest('hex')
  const ctx = {
    projectId,
    project: projects[0]!,
    scope: deps.scope,
    store: deps.store,
    assets: await deps.assets(),
    platform: deps.platform(),
  }
  const previous = running.get(projectId)
  const request = (async () => {
    await previous?.catch(() => undefined)
    return (await receipt(ctx)) ?? commit(ctx, deps.reauthorize)
  })()
  running.set(projectId, request)
  try {
    return await request
  } finally {
    if (running.get(projectId) === request) running.delete(projectId)
  }
}
