import { connectGeneratedClient } from '../src/index.mts'

export async function seedWorkspaceMembership(
  identityUrl: string,
  input: { id: string; workspaceId: string; userId: string; role: 'owner' | 'admin' | 'member' | 'viewer' },
): Promise<void> {
  const client = await connectGeneratedClient('business', identityUrl)
  try {
    await client.membership.create({
      data: {
        id: input.id,
        workspaceId: input.workspaceId,
        userId: input.userId,
        role: input.role,
      },
    })
  } finally {
    await client.$disconnect()
  }
}
