import { createHash } from 'node:crypto'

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

function withdrawnTutorial(seed: ImportsSeed): {
  bundleBatches: Row[]
  bundleEntries: Row[]
  bundleCopies: Row[]
} {
  const batchId = createHash('sha256').update(`bundle-batch-${seed.label}`).digest('hex')
  const entryId = `bundle-entry-${seed.label}`
  const userId = `user-${seed.label}`
  const shared = { workbench: 'ic', createdAt: CREATED_AT }
  return {
    bundleBatches: [
      {
        ...shared,
        id: batchId,
        source: 'tutorial',
        sourceSha256: '6'.repeat(64),
        version: 1,
        status: 'withdrawn',
        createdByUserId: userId,
        targetUserId: null,
        report: {
          counts: { discovered: 1, shared: 1, personal: 0, held: 0, failed: 0, excluded: 0 },
          rows: [{ key: 'synthetic-entry', status: 'shared', reason: 'approved' }],
        },
        withdrawnAt: '2026-01-02T00:00:00.000Z',
        withdrawnByUserId: userId,
      },
    ],
    bundleEntries: [
      {
        ...shared,
        id: entryId,
        batchId,
        sourceKey: 'synthetic-entry',
        kind: 'project',
        title: seed.names.project,
        ownerUserId: null,
        payload: { sample: 'entry' },
        media: [],
      },
    ],
    bundleCopies: [
      {
        ...shared,
        id: `bundle-copy-${seed.label}`,
        entryId,
        workspaceId: seed.workspaceId,
        ownerNamespace: seed.ownerNamespace('ic'),
        userId,
        requestId: `bundle-request-${seed.label}`,
        title: '合成副本',
        payload: { sample: 'copy' },
        revision: 1,
        updatedAt: UPDATED_AT,
      },
    ],
  }
}

export function importsFixtureRows(seed: ImportsSeed): ReturnType<typeof withdrawnTutorial> & {
  importPreflights: Row[]
  projectImports: Row[]
} {
  return {
    ...withdrawnTutorial(seed),
    importPreflights: [seedPreflight(seed)],
    projectImports: [seedProjectImport(seed)],
  }
}
