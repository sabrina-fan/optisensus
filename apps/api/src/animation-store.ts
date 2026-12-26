import { connectGeneratedClient, type BusinessModels } from '@optisensus/database'
import {
  animationRenderRecord,
  animationRenderRow,
  animationSnapshotRecord,
  animationSnapshotRow,
} from './animation-records.js'
import type {
  AnimationMode,
  AnimationRenderRecord,
  AnimationScope,
  AnimationSnapshotRecord,
} from './animation/types.js'

type Row = Record<string, unknown>

export type AnimationStore = {
  createSnapshot(record: AnimationSnapshotRecord): Promise<AnimationSnapshotRecord>
  listSnapshots(scope: AnimationScope): Promise<AnimationSnapshotRecord[]>
  findSnapshot(scope: AnimationScope, snapshotId: string): Promise<AnimationSnapshotRecord | null>
  createRender(record: AnimationRenderRecord): Promise<AnimationRenderRecord>
  listRenders(scope: AnimationScope, snapshotId: string): Promise<AnimationRenderRecord[]>
  findRender(scope: AnimationScope, renderId: string): Promise<AnimationRenderRecord | null>
  latestRender(
    scope: AnimationScope,
    snapshotId: string,
    mode: AnimationMode,
    recipeDigest: string,
  ): Promise<AnimationRenderRecord | null>
  disconnect(): Promise<void>
}

function checkedScope(scope: AnimationScope): AnimationScope {
  if (
    scope.workbench !== 'cy' ||
    scope.workspaceId.length === 0 ||
    scope.ownerNamespace.length === 0 ||
    scope.projectId.length === 0
  ) {
    throw new Error('动画数据范围无效')
  }
  return scope
}

function scopeWhere(scope: AnimationScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

async function snapshotsOf(
  client: BusinessModels,
  scope: AnimationScope,
): Promise<AnimationSnapshotRecord[]> {
  const rows: Row[] = await client.projectAnimationSnapshot.findMany({
    where: scopeWhere(scope),
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(animationSnapshotRecord)
}

async function rendersOf(
  client: BusinessModels,
  scope: AnimationScope,
  snapshotId: string,
): Promise<AnimationRenderRecord[]> {
  const rows: Row[] = await client.projectAnimationRender.findMany({
    where: { ...scopeWhere(scope), snapshotId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(animationRenderRecord)
}

export async function connectAnimationStore(projectUrl: string): Promise<AnimationStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    async createSnapshot(record) {
      const row: Row = await client.projectAnimationSnapshot.create({
        data: animationSnapshotRow({ ...record, scope: checkedScope(record.scope) }),
      })
      return animationSnapshotRecord(row)
    },
    async listSnapshots(scope) {
      return snapshotsOf(client, checkedScope(scope))
    },
    async findSnapshot(scope, snapshotId) {
      const row: Row | null = await client.projectAnimationSnapshot.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), id: snapshotId },
      })
      return row ? animationSnapshotRecord(row) : null
    },
    async createRender(record) {
      const row: Row = await client.projectAnimationRender.create({
        data: animationRenderRow({ ...record, scope: checkedScope(record.scope) }),
      })
      return animationRenderRecord(row)
    },
    async listRenders(scope, snapshotId) {
      return rendersOf(client, checkedScope(scope), snapshotId)
    },
    async findRender(scope, renderId) {
      const row: Row | null = await client.projectAnimationRender.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), id: renderId },
      })
      return row ? animationRenderRecord(row) : null
    },
    async latestRender(scope, snapshotId, mode, recipeDigest) {
      const row: Row | null = await client.projectAnimationRender.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), snapshotId, mode, recipeDigest },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      return row ? animationRenderRecord(row) : null
    },
    async disconnect() {
      await client.$disconnect()
    },
  }
}
