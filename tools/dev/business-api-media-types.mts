import type { SgNode } from '@ast-grep/napi'
import type { createMediaModules } from './business-api-media-modules.mts'

export type Binding = { issuer?: string; field?: string; endpoint?: string }
export type Media = Binding & { path: string; line: number; kind: string; expression: string }
export type Site = { path: string; node: SgNode; value: string; tag?: string | undefined }
export type CallSite = { path: string; call: SgNode }
export type MediaModules = ReturnType<typeof createMediaModules>
export type MediaScan = {
  files: Map<string, string | SgNode>
  roots: Map<string, SgNode>
  links: Map<string, Map<string, string>>
  props: Map<string, Site[]>
  sinks: Site[]
  callSites: Map<string, CallSite[]>
  modules: MediaModules
}
