type Row = Record<string, unknown>

type ImportsSeed = {
  label: string
  names: { project: string }
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

function seedPreflight(seed: ImportsSeed): Row {
  return {
    id: `import-preflight-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    createdByUserId: `user-${seed.label}`,
    archiveSha256: '3'.repeat(64),
    archiveByteSize: BigInt(64),
    archiveFileName: 'synthetic-import.zip',
    format: 'infinite-canvas',
    formatVersion: 3,
    manifestHash: '4'.repeat(64),
    includeAccountData: false,
    status: 'completed',
    report: { ready: true, sample: 'preflight' },
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function seedProjectImport(seed: ImportsSeed): Row {
  return {
    id: `project-import-${seed.label}`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    preflightId: `import-preflight-${seed.label}`,
    archiveSha256: '3'.repeat(64),
    archiveByteSize: BigInt(64),
    format: 'infinite-canvas',
    formatVersion: 3,
    sourceProjectId: 'synthetic-source-ic',
    sourceVersion: '2026-12-24T00:00:00.000Z',
    sourceDigest: '5'.repeat(64),
    projectId: `project-${seed.label}-ic`,
    name: seed.names.project,
    snapshot: { sample: 'snapshot' },
    report: { sample: 'report' },
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function importsFixtureRows(seed: ImportsSeed): {
  importPreflights: Row[]
  projectImports: Row[]
} {
  return {
    importPreflights: [seedPreflight(seed)],
    projectImports: [seedProjectImport(seed)],
  }
}
