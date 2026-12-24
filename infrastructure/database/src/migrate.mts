import { resolveMigrationConfig, type EnvRecord } from './config.mts'
import { runPrisma } from './exec.mts'
import { MIGRATION_ENV_KEYS } from './roles.mts'

export type MigrationResult = {
  auth: string
  business: string
}

export async function migrateAll(env: EnvRecord): Promise<MigrationResult> {
  const config = resolveMigrationConfig(env)
  const auth = await runPrisma(['migrate', 'deploy', '--config', 'prisma.auth.config.ts'], {
    [MIGRATION_ENV_KEYS.auth]: config.auth,
  })
  const business = await runPrisma(['migrate', 'deploy', '--config', 'prisma.business.config.ts'], {
    [MIGRATION_ENV_KEYS.business]: config.business,
  })
  return { auth, business }
}
