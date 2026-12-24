import { connectGeneratedClient } from '../src/prisma.mts'

export async function businessTaskTableDump(assetsUrl: string): Promise<string> {
  const client = await connectGeneratedClient('business', assetsUrl)
  try {
    const rows = await Promise.all([
      client.businessTask.findMany(),
      client.businessTaskIntent.findMany(),
      client.businessTaskOutbox.findMany(),
      client.businessTaskEvent.findMany(),
    ])
    return JSON.stringify(rows, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    )
  } finally {
    await client.$disconnect()
  }
}
