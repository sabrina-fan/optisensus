import type { MigrationSourceKind, MigrationWorkbench } from './types.ts'

export type CatalogFile = {
  readonly sourceKey: string
  readonly absolutePath: string
  readonly relativePath: string
  readonly name: string
  readonly kind: MigrationSourceKind
  readonly digest: string
  readonly bytes: number
  readonly extension: string
  readonly credentialBearing: boolean
  readonly rejectedCode: string | null
}

export type CatalogUnit = {
  readonly id: string
  readonly kind: MigrationSourceKind
  readonly workbench: MigrationWorkbench
  readonly directory: string | null
  readonly manifest: CatalogFile | null
  readonly files: readonly CatalogFile[]
  readonly credentialBearing: boolean
}

export type CatalogResult = {
  readonly files: readonly CatalogFile[]
  readonly units: readonly CatalogUnit[]
  readonly sourceDigest: string
}
