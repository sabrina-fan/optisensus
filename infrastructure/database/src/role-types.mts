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
  | 'gallery'
  | 'observability'
  | 'jm'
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
  | 'gallery_app'
  | 'observability_app'
  | 'jm_app'
  | 'workflows_app'
export type MigratorRole = 'auth_migrator' | 'business_migrator'
export type RoleName = RuntimeRole | MigratorRole
export type RolePasswords = Readonly<Record<RoleName, string>>
export type SchemaName = 'auth' | 'business'

export type OwnedTable = {
  owner: string
  schema: SchemaName
  table: string
  model: string
  delegate: string
  role: RuntimeRole
}
