import type { JsonValue, TemplateKind, TemplateScope, TemplateSummary, TemplateVersion } from './types.ts'

export type CreateTemplateInput = {
  scope: TemplateScope
  kind: TemplateKind
  name: string
  snapshot: JsonValue
}

export type UpdateTemplateInput = {
  scope: TemplateScope
  kind: TemplateKind
  templateId: string
  expectedVersion: number
  snapshot: JsonValue
}

export type CopyTemplateInput = {
  scope: TemplateScope
  kind: TemplateKind
  sourceTemplateId: string
  sourceVersion: number
  name: string
}

export type ReadTemplateInput = {
  scope: TemplateScope
  kind: TemplateKind
  templateId: string
  version: number
  purpose?: 'historical' | 'new-run'
}

export type ListTemplatesInput = {
  scope: TemplateScope
  kind: TemplateKind
  includeRetired?: boolean
}

export type RetireTemplateInput = {
  scope: TemplateScope
  kind: TemplateKind
  templateId: string
  expectedVersion: number
}

export interface TemplateOperations {
  create(input: CreateTemplateInput): TemplateVersion
  update(input: UpdateTemplateInput): TemplateVersion
  copy(input: CopyTemplateInput): TemplateVersion
  read(input: ReadTemplateInput): TemplateVersion
  list(input: ListTemplatesInput): TemplateSummary[]
  retire(input: RetireTemplateInput): TemplateSummary
}
