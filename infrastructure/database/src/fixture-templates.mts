type Row = Record<string, unknown>

type TemplateSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const templateSeeds = [
  { workbench: 'ic', kind: 'workflow' },
  { workbench: 'cy', kind: 'editing-style' },
  { workbench: 'jm', kind: 'narration' },
] as const

function seedBase(seed: TemplateSeed, workbench: string) {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace(workbench),
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function seedTemplate(seed: TemplateSeed, workbench: string, kind: string): Row {
  return {
    id: `template-${seed.label}-${kind}`,
    ...seedBase(seed, workbench),
    workbench,
    kind,
    name: `合成模板-${kind}`,
    status: 'active',
    latestVersion: 1,
    createdByUserId: `user-${seed.label}`,
  }
}

function seedTemplateVersion(seed: TemplateSeed, workbench: string, kind: string): Row {
  return {
    id: `template-version-${seed.label}-${kind}-1`,
    templateId: `template-${seed.label}-${kind}`,
    version: 1,
    snapshot: { sample: kind },
    snapshotHash: (kind === 'workflow' ? '3' : kind === 'editing-style' ? '4' : '5').repeat(64),
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

export function templateFixtureRows(seed: TemplateSeed): {
  templates: Row[]
  templateVersions: Row[]
} {
  return {
    templates: templateSeeds.map(({ workbench, kind }) => seedTemplate(seed, workbench, kind)),
    templateVersions: templateSeeds.map(({ workbench, kind }) => seedTemplateVersion(seed, workbench, kind)),
  }
}
