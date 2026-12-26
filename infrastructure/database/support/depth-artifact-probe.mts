import type { ConnectedBusinessClient } from '../src/index.mts'

type Row = Record<string, unknown>

export type DepthArtifactProbeRow = {
  id: string
  jobId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  kind: string
  contentType: string
  bytes: number
  sha256: string
  frameCount: number
  frameIntervalMs: number
  width: number
  height: number
  platformVersionId: string
  holderId: string
  timeBaseNumerator: number
  timeBaseDenominator: number
  createdAt: Date
}

export type DepthOutboxProbeRow = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: string
  platformVersionId: string
  holderId: string
  operation: string
  status: string
  attempts: number
  leaseOwner: string | null
  leaseExpiresAt: Date | null
  completedAt: Date | null
}

export async function depthArtifactsByJob(
  client: ConnectedBusinessClient,
  jobId: string,
): Promise<DepthArtifactProbeRow[]> {
  const rows = await client.depthArtifact.findMany({ where: { jobId } })
  return rows as unknown as DepthArtifactProbeRow[]
}

export async function depthOutboxByWorkspace(
  client: ConnectedBusinessClient,
  workspaceId: string,
): Promise<DepthOutboxProbeRow[]> {
  const rows = await client.depthHoldOutbox.findMany({ where: { workspaceId } })
  return rows as unknown as DepthOutboxProbeRow[]
}

export async function depthJobById(client: ConnectedBusinessClient, jobId: string): Promise<Row | null> {
  return (await client.depthJob.findFirst({ where: { id: jobId } })) as Row | null
}

export async function depthJobByIdempotency(
  client: ConnectedBusinessClient,
  input: {
    workspaceId: string
    ownerNamespace: string
    projectId: string
    idempotencyKey: string
  },
): Promise<Row | null> {
  return (await client.depthJob.findFirst({
    where: {
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      projectId: input.projectId,
      idempotencyKey: input.idempotencyKey,
    },
  })) as Row | null
}

export async function createDepthArtifactForTest(
  client: ConnectedBusinessClient,
  data: DepthArtifactProbeRow,
): Promise<void> {
  await client.depthArtifact.create({ data: data as unknown as Row })
}

export async function deleteDepthArtifactForTest(client: ConnectedBusinessClient, id: string): Promise<void> {
  await client.depthArtifact.deleteMany({ where: { id } })
}

export async function setDepthArtifactPlatformVersionForTest(
  client: ConnectedBusinessClient,
  id: string,
  platformVersionId: string,
): Promise<void> {
  await client.depthArtifact.updateMany({ where: { id }, data: { platformVersionId } })
}

export async function expireDepthOutboxForTest(
  client: ConnectedBusinessClient,
  id: string,
  leaseOwner: string,
) {
  const result = await client.depthHoldOutbox.updateMany({
    where: { id, leaseOwner, status: 'pending' },
    data: { leaseExpiresAt: new Date(0) },
  })
  if (result.count !== 1) throw new Error('未找到测试中的深度持有租约')
}
