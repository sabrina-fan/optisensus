import { adminSqlExecute, type TestSpace } from '../src/index.mts'
import { assertTestDatabaseMarker } from '../src/bootstrap.mts'

export async function withRejectedBundleEntry(space: TestSpace, run: () => Promise<void>) {
  const db = space.migrationEnv.OPTISENSUS_BUSINESS_MIGRATION_URL!
  await assertTestDatabaseMarker(db, space.database)
  await adminSqlExecute(
    db,
    "ALTER TABLE business.bundle_entries ADD CONSTRAINT synthetic_write_failure CHECK (source_key <> 'second-case')",
  )
  try {
    await run()
  } finally {
    await adminSqlExecute(db, 'ALTER TABLE business.bundle_entries DROP CONSTRAINT synthetic_write_failure')
  }
}
