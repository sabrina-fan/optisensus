import { connectGeneratedClient } from '../src/prisma.mts'

async function updateCheckpointStateDigest(
  projectUrl: string,
  checkpointId: string,
  stateDigest: string,
): Promise<void> {
  const client = await connectGeneratedClient('business', projectUrl)
  try {
    await client.projectEditApprovalCheckpoint.updateMany({
      where: { id: checkpointId, status: 'active' },
      data: { stateDigest },
    })
  } finally {
    await client.$disconnect()
  }
}

export async function corruptActiveCheckpointDigest(projectUrl: string, checkpointId: string): Promise<void> {
  await updateCheckpointStateDigest(projectUrl, checkpointId, '0'.repeat(64))
}

export async function backdateHistoryExpiry(
  projectUrl: string,
  historyId: string,
  expiresAt: string,
): Promise<void> {
  const client = await connectGeneratedClient('business', projectUrl)
  try {
    await client.projectHistoryVersion.updateMany({
      where: { id: historyId },
      data: { expiresAt: new Date(expiresAt) },
    })
  } finally {
    await client.$disconnect()
  }
}

export async function tamperHistoryOutputSha(
  projectUrl: string,
  historyId: string,
  outputSha256: string,
): Promise<void> {
  const client = await connectGeneratedClient('business', projectUrl)
  try {
    await client.projectHistoryVersion.updateMany({
      where: { id: historyId },
      data: { outputSha256 },
    })
  } finally {
    await client.$disconnect()
  }
}
