import { connectGeneratedClient } from '../src/index.mts'

export async function seedProjectDates(projectUrl: string, ids: string[], date: Date): Promise<number> {
  const client = await connectGeneratedClient('business', projectUrl)
  try {
    const result = await client.project.updateMany({
      where: { id: { in: ids } },
      data: { createdAt: date, updatedAt: date },
    })
    return result.count
  } finally {
    await client.$disconnect()
  }
}

export async function seedWorkspaceMembership(
  identityUrl: string,
  input: {
    id: string
    workspaceId: string
    userId: string
    grants: Record<string, 'admin' | 'member' | 'viewer'>
  },
): Promise<void> {
  const client = await connectGeneratedClient('business', identityUrl)
  try {
    await client.membership.create({
      data: {
        id: input.id,
        workspaceId: input.workspaceId,
        userId: input.userId,
        workbenchRoles: input.grants,
      },
    })
  } finally {
    await client.$disconnect()
  }
}
