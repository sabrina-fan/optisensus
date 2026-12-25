import type { ConnectedBusinessClient } from '../src/prisma.mts'

export type RemakeReferenceSeed = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly assetId: string
  readonly sourceVersionId: string
  readonly sourceObjectVersion?: string
  readonly sha256: string
  readonly contentType: string
  readonly fileName?: string
  readonly probe: Record<string, unknown>
  readonly createdByUserId?: string
  readonly byteSize?: bigint
}

export async function seedRemakeReference(
  client: ConnectedBusinessClient,
  input: RemakeReferenceSeed,
): Promise<void> {
  await client.remakeReference.create({
    data: {
      id: input.id,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      workbench: 'ic',
      projectId: input.projectId,
      assetId: input.assetId,
      sourceVersionId: input.sourceVersionId,
      sourceObjectVersion: input.sourceObjectVersion ?? 'obj_remake_seed_1',
      sha256: input.sha256,
      byteSize: input.byteSize ?? BigInt(1024),
      contentType: input.contentType,
      fileName: input.fileName ?? 'remake.mp4',
      probeJson: input.probe,
      createdByUserId: input.createdByUserId ?? 'user_depth_test',
      createdAt: new Date(),
    },
  })
}
