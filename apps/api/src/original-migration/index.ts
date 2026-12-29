export { readIcSourceBindings, icSourceDigest } from './ic-binding-file.ts'
export type { IcSourceBinding } from './ic-binding-file.ts'
export { createIcSourceAdapters } from './ic-source-adapters.ts'
export { createProjectAdapters } from './project-adapters.ts'
export {
  assertVerifiedSourceHandleUnchanged,
  catalogSources,
  openVerifiedSourceHandle,
  readVerifiedSourceFile,
} from './catalog.ts'
export type {
  CatalogFile,
  CatalogResult,
  CatalogUnit,
  SourceIdentity,
  SourceRootIdentity,
} from './catalog-types.ts'
export { runOriginalMigration } from './engine.ts'
export type { MigrationRunOptions } from './engine.ts'
export { personalAssetHolderId } from './adapter-types.ts'
export { MigrationLedger } from './ledger.ts'
export { ArtifactStore } from './artifact-store.ts'
export { LocalObjectStorePlatform } from './local-object-store.ts'
export {
  assertMigrationPathsIsolated,
  probeMigrationDatabaseEnv,
  validateMigrationAccessScope,
  validateMigrationDatabaseEnv,
  validateMigrationProjectMappings,
} from './guardrails.ts'
export type { MigrationDatabaseEntry, MigrationDatabaseSpec } from './guardrails.ts'
export type {
  Adapter,
  AdapterContext,
  AdapterFileOutcome,
  AdapterMapping,
  AdapterResult,
  CyStudioAdapterDeps,
  CyStudioProjectIdFor,
  CyStudioProjectTarget,
  MigrationDeps,
  MigrationAccessStore,
  MigrationImportsStore,
  MigrationPersonalAssetStore,
  PersonalAssetCompareAndRemove,
} from './adapter-types.ts'
export type {
  MigrationCommand,
  MigrationFileReport,
  MigrationMappingReport,
  MigrationPaths,
  MigrationProjectMapping,
  MigrationProjectWorkbench,
  MigrationReport,
  MigrationRequest,
  MigrationRollbackReport,
  MigrationRollbackTarget,
  MigrationRunSummary,
  MigrationScope,
  MigrationSourceKind,
  MigrationTarget,
  MigrationUnitReport,
} from './types.ts'
