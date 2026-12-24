import { OWNERSHIP } from './ownership-tables.mts'
import type { Domain, MigratorRole, OwnedTable, RoleName, RuntimeModule, RuntimeRole } from './role-types.mts'

export type {
  Domain,
  MigratorRole,
  OwnedTable,
  RoleName,
  RolePasswords,
  RuntimeModule,
  RuntimeRole,
  SchemaName,
} from './role-types.mts'
export { OWNERSHIP } from './ownership-tables.mts'

export const RUNTIME_ENV_KEYS: Readonly<Record<RuntimeModule, string>> = {
  auth: 'OPTISENSUS_AUTH_DATABASE_URL',
  identity: 'OPTISENSUS_IDENTITY_DATABASE_URL',
  project: 'OPTISENSUS_PROJECT_DATABASE_URL',
  assets: 'OPTISENSUS_ASSETS_DATABASE_URL',
  templates: 'OPTISENSUS_TEMPLATES_DATABASE_URL',
  canvas: 'OPTISENSUS_CANVAS_DATABASE_URL',
  books: 'OPTISENSUS_BOOKS_DATABASE_URL',
  imports: 'OPTISENSUS_IMPORTS_DATABASE_URL',
  delivery: 'OPTISENSUS_DELIVERY_DATABASE_URL',
  library: 'OPTISENSUS_LIBRARY_DATABASE_URL',
  gallery: 'OPTISENSUS_GALLERY_DATABASE_URL',
  observability: 'OPTISENSUS_OBSERVABILITY_DATABASE_URL',
  jm: 'OPTISENSUS_JM_DATABASE_URL',
  workflows: 'OPTISENSUS_WORKFLOWS_DATABASE_URL',
}

export const MIGRATION_ENV_KEYS: Readonly<Record<Domain, string>> = {
  auth: 'OPTISENSUS_AUTH_MIGRATION_URL',
  business: 'OPTISENSUS_BUSINESS_MIGRATION_URL',
}

export const RUNTIME_ROLES: Readonly<Record<RuntimeModule, RuntimeRole>> = {
  auth: 'auth_app',
  identity: 'identity_app',
  project: 'project_app',
  assets: 'assets_app',
  templates: 'templates_app',
  canvas: 'canvas_app',
  books: 'books_app',
  imports: 'imports_app',
  delivery: 'delivery_app',
  library: 'library_app',
  gallery: 'gallery_app',
  observability: 'observability_app',
  jm: 'jm_app',
  workflows: 'workflows_app',
}

export const MIGRATOR_ROLES: Readonly<Record<Domain, MigratorRole>> = {
  auth: 'auth_migrator',
  business: 'business_migrator',
}

export const MODULE_DOMAINS: Readonly<Record<RuntimeModule, Domain>> = {
  auth: 'auth',
  identity: 'business',
  project: 'business',
  assets: 'business',
  templates: 'business',
  canvas: 'business',
  books: 'business',
  imports: 'business',
  delivery: 'business',
  library: 'business',
  gallery: 'business',
  observability: 'business',
  jm: 'business',
  workflows: 'business',
}

export const ROLE_NAMES: readonly RoleName[] = [
  'auth_migrator',
  'business_migrator',
  'auth_app',
  'identity_app',
  'project_app',
  'assets_app',
  'templates_app',
  'canvas_app',
  'books_app',
  'imports_app',
  'delivery_app',
  'library_app',
  'gallery_app',
  'observability_app',
  'jm_app',
  'workflows_app',
]

export const MIGRATOR_ROLE_NAMES: readonly MigratorRole[] = ['auth_migrator', 'business_migrator']
export const RUNTIME_ROLE_NAMES: readonly RuntimeRole[] = [
  'auth_app',
  'identity_app',
  'project_app',
  'assets_app',
  'templates_app',
  'canvas_app',
  'books_app',
  'imports_app',
  'delivery_app',
  'library_app',
  'gallery_app',
  'observability_app',
  'jm_app',
  'workflows_app',
]

export function tablesForRole(role: RuntimeRole): readonly OwnedTable[] {
  return OWNERSHIP.filter((entry) => entry.role === role)
}

export function runtimeRoleForModule(module: RuntimeModule): RuntimeRole {
  return RUNTIME_ROLES[module]
}
