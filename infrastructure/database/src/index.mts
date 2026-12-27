export {
  MIGRATION_ENV_KEYS,
  MIGRATOR_ROLES,
  MODULE_DOMAINS,
  OWNERSHIP,
  ROLE_NAMES,
  RUNTIME_ENV_KEYS,
  RUNTIME_ROLES,
  RUNTIME_ROLE_NAMES,
  MIGRATOR_ROLE_NAMES,
  runtimeRoleForModule,
  tablesForRole,
} from './roles.mts'
export type {
  Domain,
  MigratorRole,
  OwnedTable,
  RuntimeModule,
  RuntimeRole,
  RoleName,
  RolePasswords,
  SchemaName,
} from './roles.mts'
export {
  DatabaseConfigError,
  resolveAuthRuntimeUrl,
  resolveMigrationConfig,
  resolveRuntimeConfig,
  resolveRuntimeUrl,
} from './config.mts'
export type { EnvRecord, MigrationConfig, RuntimeConfig } from './config.mts'
export { sanitizedEnv } from './env.mts'
export { UnsafeTestSpaceError } from './errors.mts'
export { connectionUrl, databaseAdminUrl } from './urls.mts'
export type { ConnectionOptions } from './urls.mts'
export { packageRootDirectory, prismaCliPath, runPrisma } from './exec.mts'
export { generateClients } from './generate.mts'
export { migrateAll } from './migrate.mts'
export type { MigrationResult } from './migrate.mts'
export {
  DATABASE_MARKER,
  TEST_DATABASE_PATTERN,
  assertTestDatabaseMarker,
  assertTestDatabaseName,
  bootstrapClusterRoles,
  bootstrapDatabase,
  createDomainSchemas,
  createTestDatabase,
  dropTestDatabase,
  recreateDomainSchemas,
  testDatabaseExists,
} from './bootstrap.mts'
export { adminSqlExecute, adminSqlSelect, adminSqlTransaction } from './admin-sql.mts'
export type { SqlExecResult, SqlExecutor } from './admin-sql.mts'
export {
  businessDbNull,
  clientForRole,
  connectGeneratedClient,
  countOwnedTables,
  createRuntimeDatabase,
} from './prisma.mts'
export type {
  AuthModels,
  AuthTransaction,
  BusinessModels,
  BusinessTransaction,
  ConnectedAuthClient,
  ConnectedBusinessClient,
  GeneratedClient,
  RecordDelegate,
  RuntimeDatabase,
} from './prisma.mts'
export { batchRows, seedSyntheticBatch, syntheticBatch } from './fixture.mts'
export type { SyntheticBatch } from './fixture.mts'
export { summarizeSpace } from './summary.mts'
export { AuthError, PLATFORM_ADMIN_ROLE, createAuthService } from './auth-service.mts'
export type {
  AuthErrorCode,
  AuthService,
  AuthServiceConfig,
  PlatformAdminGrantResult,
  AuthSession,
  AuthSessionResult,
  AuthUser,
  PasswordResetRequestView,
  PasswordResetStatus,
} from './auth-service.mts'
export type { SpaceSummary, TableSummary } from './summary.mts'
export {
  buildMigrationEnv,
  buildRuntimeEnv,
  listCrossSchemaDependencies,
  provisionTestSpace,
  rebuildTestSpace,
} from './test-space.mts'
export type { ProvisionTestSpaceOptions, TestSpace } from './test-space.mts'
export { replaceIcSkills } from './ic-system-skills.mts'
