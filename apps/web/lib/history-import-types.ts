import type { WorkbenchKind } from './workbench-model.ts'
export type Scope = { workspaceId: string; workbench: WorkbenchKind }
export type Archive = { fileName: string; archiveBase64: string }
export type Preview = {
  id: string
  ready: boolean
  sha: string
  format: string
  projects: string[]
  files: number
  references: number
  issues: string[]
}
export type Receipt = {
  id: string
  projectId: string
  name: string
  createdAt: string
  source: string
  version: string
  media: string[]
}

type Result<T> = Promise<T | { error: string }>
export type Client = {
  preflight: (scope: Scope, archive: Archive, signal: AbortSignal) => Result<{ preview: Preview }>
  confirm: (
    scope: Scope,
    archive: Archive,
    check: Preview,
    signal: AbortSignal,
  ) => Result<{ imports: Receipt[]; reused: boolean }>
  getImport: (scope: Scope, id: string, signal: AbortSignal) => Result<{ record: Receipt }>
}
