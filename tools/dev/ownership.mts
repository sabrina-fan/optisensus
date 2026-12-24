export { permissions, validateRegistry } from './ownership-registry.mts'
export type { AccessBoundaries, AccessOptions, OwnershipRegistry, Table } from './ownership-registry.mts'
export { checkAccess, checkOwnership } from './ownership-scan.mts'
export { validateRealTableRegistry } from './ownership-evidence.mts'
export type {
  MigrationEvidence,
  MigrationSetEvidence,
  RealTableEvidence,
  RoleOwnership,
  SchemaEvidence,
} from './ownership-evidence.mts'
