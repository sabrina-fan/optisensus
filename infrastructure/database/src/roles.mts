import { WORKFLOW_OWNED_TABLES } from './workflow-roles.mts'

export type Domain = 'auth' | 'business'
export type RuntimeModule =
  | 'auth'
  | 'identity'
  | 'project'
  | 'assets'
  | 'templates'
  | 'canvas'
  | 'books'
  | 'imports'
  | 'delivery'
  | 'library'
  | 'workflows'
export type RuntimeRole =
  | 'auth_app'
  | 'identity_app'
  | 'project_app'
  | 'assets_app'
  | 'templates_app'
  | 'canvas_app'
  | 'books_app'
  | 'imports_app'
  | 'delivery_app'
  | 'library_app'
  | 'workflows_app'
export type MigratorRole = 'auth_migrator' | 'business_migrator'
export type RoleName = RuntimeRole | MigratorRole
export type RolePasswords = Readonly<Record<RoleName, string>>
export type SchemaName = 'auth' | 'business'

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
  workflows: 'business',
}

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
  'workflows_app',
]

export const ROLE_NAMES: readonly RoleName[] = [...MIGRATOR_ROLE_NAMES, ...RUNTIME_ROLE_NAMES]

export type OwnedTable = {
  owner: string
  schema: SchemaName
  table: string
  model: string
  delegate: string
  role: RuntimeRole
}

export const OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/auth',
    schema: 'auth',
    table: 'user',
    model: 'User',
    delegate: 'user',
    role: 'auth_app',
  },
  {
    owner: 'platform/auth',
    schema: 'auth',
    table: 'session',
    model: 'Session',
    delegate: 'session',
    role: 'auth_app',
  },
  {
    owner: 'platform/auth',
    schema: 'auth',
    table: 'account',
    model: 'Account',
    delegate: 'account',
    role: 'auth_app',
  },
  {
    owner: 'platform/auth',
    schema: 'auth',
    table: 'verification',
    model: 'Verification',
    delegate: 'verification',
    role: 'auth_app',
  },
  {
    owner: 'platform/auth',
    schema: 'auth',
    table: 'organization',
    model: 'Organization',
    delegate: 'organization',
    role: 'auth_app',
  },
  {
    owner: 'platform/auth',
    schema: 'auth',
    table: 'member',
    model: 'Member',
    delegate: 'member',
    role: 'auth_app',
  },
  {
    owner: 'platform/auth',
    schema: 'auth',
    table: 'invitation',
    model: 'Invitation',
    delegate: 'invitation',
    role: 'auth_app',
  },
  {
    owner: 'platform/auth',
    schema: 'auth',
    table: 'password_reset_request',
    model: 'PasswordResetRequest',
    delegate: 'passwordResetRequest',
    role: 'auth_app',
  },
  {
    owner: 'platform/identity',
    schema: 'business',
    table: 'workspaces',
    model: 'Workspace',
    delegate: 'workspace',
    role: 'identity_app',
  },
  {
    owner: 'platform/identity',
    schema: 'business',
    table: 'memberships',
    model: 'Membership',
    delegate: 'membership',
    role: 'identity_app',
  },
  {
    owner: 'platform/identity',
    schema: 'business',
    table: 'invitations',
    model: 'Invitation',
    delegate: 'invitation',
    role: 'identity_app',
  },
  {
    owner: 'platform/identity',
    schema: 'business',
    table: 'workbench_entitlements',
    model: 'WorkbenchEntitlement',
    delegate: 'workbenchEntitlement',
    role: 'identity_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'projects',
    model: 'Project',
    delegate: 'project',
    role: 'project_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'assets',
    model: 'Asset',
    delegate: 'asset',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'asset_upload_intents',
    model: 'AssetUploadIntent',
    delegate: 'assetUploadIntent',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'asset_version_links',
    model: 'AssetVersionLink',
    delegate: 'assetVersionLink',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'asset_references',
    model: 'AssetReference',
    delegate: 'assetReference',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'asset_hold_outbox',
    model: 'AssetHoldOutbox',
    delegate: 'assetHoldOutbox',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'business_tasks',
    model: 'BusinessTask',
    delegate: 'businessTask',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'business_task_intents',
    model: 'BusinessTaskIntent',
    delegate: 'businessTaskIntent',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'business_task_outbox',
    model: 'BusinessTaskOutbox',
    delegate: 'businessTaskOutbox',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'business_task_events',
    model: 'BusinessTaskEvent',
    delegate: 'businessTaskEvent',
    role: 'assets_app',
  },
  {
    owner: 'platform/templates',
    schema: 'business',
    table: 'templates',
    model: 'Template',
    delegate: 'template',
    role: 'templates_app',
  },
  {
    owner: 'platform/templates',
    schema: 'business',
    table: 'template_versions',
    model: 'TemplateVersion',
    delegate: 'templateVersion',
    role: 'templates_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'canvas_projects',
    model: 'CanvasProject',
    delegate: 'canvasProject',
    role: 'canvas_app',
  },
  {
    owner: 'platform/books',
    schema: 'business',
    table: 'books',
    model: 'Book',
    delegate: 'book',
    role: 'books_app',
  },
  {
    owner: 'platform/books',
    schema: 'business',
    table: 'book_pages',
    model: 'BookPage',
    delegate: 'bookPage',
    role: 'books_app',
  },
  {
    owner: 'platform/books',
    schema: 'business',
    table: 'book_page_images',
    model: 'BookPageImage',
    delegate: 'bookPageImage',
    role: 'books_app',
  },
  {
    owner: 'platform/imports',
    schema: 'business',
    table: 'import_preflights',
    model: 'ImportPreflight',
    delegate: 'importPreflight',
    role: 'imports_app',
  },
  {
    owner: 'platform/imports',
    schema: 'business',
    table: 'project_imports',
    model: 'ProjectImport',
    delegate: 'projectImport',
    role: 'imports_app',
  },
  {
    owner: 'platform/delivery',
    schema: 'business',
    table: 'delivery_archives',
    model: 'DeliveryArchive',
    delegate: 'deliveryArchive',
    role: 'delivery_app',
  },
  {
    owner: 'platform/delivery',
    schema: 'business',
    table: 'delivery_items',
    model: 'DeliveryItem',
    delegate: 'deliveryItem',
    role: 'delivery_app',
  },
  {
    owner: 'platform/delivery',
    schema: 'business',
    table: 'delivery_download_grants',
    model: 'DeliveryDownloadGrant',
    delegate: 'deliveryDownloadGrant',
    role: 'delivery_app',
  },
  {
    owner: 'platform/library',
    schema: 'business',
    table: 'library_items',
    model: 'LibraryItem',
    delegate: 'libraryItem',
    role: 'library_app',
  },
  {
    owner: 'platform/library',
    schema: 'business',
    table: 'library_jobs',
    model: 'LibraryJob',
    delegate: 'libraryJob',
    role: 'library_app',
  },
  ...WORKFLOW_OWNED_TABLES,
]

export function tablesForRole(role: RuntimeRole): readonly OwnedTable[] {
  return OWNERSHIP.filter((entry) => entry.role === role)
}

export function runtimeRoleForModule(module: RuntimeModule): RuntimeRole {
  return RUNTIME_ROLES[module]
}
