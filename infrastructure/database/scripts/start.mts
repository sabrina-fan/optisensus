import { countOwnedTables, createRuntimeDatabase } from '../src/index.mts'

async function main(): Promise<void> {
  const db = await createRuntimeDatabase(process.env)
  try {
    const roles = await db.currentRoles()
    const counts = await countOwnedTables(db)
    process.stdout.write(
      `${JSON.stringify({ status: 'ready', service: 'optisensus-database', roles, counts })}\n`,
    )
  } finally {
    await db.disconnect()
  }
}

await main()
