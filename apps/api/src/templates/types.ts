export type Workbench = 'ic' | 'cy' | 'jm'
export type TemplateKind = 'workflow' | 'editing-style' | 'narration'
export type TemplateStatus = 'active' | 'retired'

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

export type TemplateScope = {
  ownerNamespace: string
  workbench: Workbench
}

export type TemplateVersion = {
  templateId: string
  version: number
  name: string
  kind: TemplateKind
  workbench: Workbench
  snapshot: JsonValue
  snapshotHash: string
}

export type TemplateSummary = {
  templateId: string
  name: string
  kind: TemplateKind
  workbench: Workbench
  latestVersion: number
  status: TemplateStatus
}
