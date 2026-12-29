import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildZip } from './imports-zip-builder.mts'
import type { AdapterContext, AdapterResult } from '../../src/original-migration/adapter-types.ts'
import type { MigrationLedger, MigrationRequest } from '../../src/original-migration/index.ts'
export function requestOf(source: string, cache: string): MigrationRequest {
  return {
    sources: [source],
    scope: {
      workspaceId: 'ws-original-unit',
      ownerNamespace: 'ns-original-unit',
      userId: 'user-original-unit',
    },
    paths: {
      ledgerFile: join(cache, 'migration-ledger.sqlite'),
      artifactsDir: join(cache, 'artifacts'),
      objectStoreDir: join(cache, 'object-store'),
    },
  }
}

export function mappedResult(
  context: AdapterContext,
  options: {
    status: 'created' | 'reused'
    targetKind?: string
    targetId?: string
    targets?: AdapterResult['targets']
  },
): AdapterResult {
  const file = context.unit.manifest ?? context.unit.files[0]!
  const targetKind = options.targetKind ?? 'jm_task'
  const targetId = options.targetId ?? 'jmt_unit_test'
  const targets = options.targets ?? [
    {
      kind: targetKind,
      id: targetId,
      status: options.status,
      rollback: targetKind === 'canvas_project' ? ('removed' as const) : ('retained' as const),
    },
  ]
  return {
    status: 'mapped',
    metrics: { files: context.unit.files.length },
    targets,
    mappings: targets.map((target) => ({
      sourceKey: file.sourceKey,
      targetKind: target.kind,
      targetId: target.id,
      status: options.status,
      reasonCodes: ['UNIT_TEST_MAPPED'],
    })),
    fileOutcomes: context.unit.files.map((entry) => ({
      sourceKey: entry.sourceKey,
      disposition: entry.sourceKey === file.sourceKey ? ('mapped' as const) : ('raw_preserved' as const),
      reasonCodes: ['UNIT_TEST_PRESERVED'],
      ...(entry.sourceKey === file.sourceKey ? { targetKind, targetId } : {}),
    })),
    missingReferenceDigests: [],
    unmappedFields: [],
    reasonCodes: ['UNIT_TEST_MAPPED'],
    originalPreserved: true,
  }
}

export async function writeCredentialSources(source: string) {
  await mkdir(join(source, 'task'), { recursive: true })
  await writeFile(
    join(source, 'task/task.json'),
    JSON.stringify({
      id: 'task-safe',
      name: 'synthetic',
      segments: [],
      output: '',
    }),
  )
  await writeFile(join(source, 'task/media.mp4'), 'safe-media')
  await writeFile(join(source, 'task/cookies.txt'), 'token = UNIT_SECRET_VALUE')
  await writeFile(
    join(source, 'secret.zip'),
    buildZip([
      {
        name: 'projects.json',
        data: JSON.stringify({ app: 'infinite-canvas', version: 3, apiKey: 'ZIP_SECRET_VALUE' }),
      },
    ]),
  )
}

export function planUnitBatch(ledger: MigrationLedger) {
  const batch = ledger.createBatch({
    id: 'batch-unit',
    sourceDigest: 'a'.repeat(64),
    workspaceId: 'ws-unit',
    ownerNamespace: 'ns-unit',
    userId: 'user-unit',
    scopeFingerprint: 'scope-unit',
  })
  ledger.replacePlan({
    batchId: batch.id,
    files: [
      {
        sourceKey: 'src_unit',
        kind: 'jm-task',
        digest: 'b'.repeat(64),
        bytes: 1,
        extension: 'json',
        disposition: 'raw_preserved',
        reasonCodes: ['ORIGINAL_PRESERVED'],
        artifactKind: 'raw',
      },
    ],
    artifacts: [],
  })
  return batch
}

export function unitMapping() {
  return {
    sourceKey: 'src_unit',
    sourceKind: 'jm-task' as const,
    sourceDigest: 'b'.repeat(64),
    targetKind: 'jm_task',
    targetId: 'jmt_unit',
    status: 'created' as const,
    reasonCodes: ['UNIT_TEST_MAPPED'],
  }
}
