import { createHash } from 'node:crypto'
import type { RuntimeStorageCleanupFixture } from '../../../../infrastructure/database/support/qa-storage-cleanup-runtime-db.mts'
import { FINAL_COS_PREFIX } from './qa-shared-real-external-common.mts'

type ExpectedScope = {
  runId: string
  bucket: string
  region: string
  clientId: string
  environment: string
  tenantId: string
  namespaces: readonly string[]
  fileNames: readonly string[]
}

export function cosDisposition(value: string | undefined) {
  if (value === undefined || value === 'retain') return 'retain'
  if (value === 'delete') return 'delete'
  throw new Error('QA_SHARED_COS_CLEANUP 仅接受 retain 或 delete')
}

export function cosTestPrefix(runId: string) {
  if (!/^qaload-\d{6}-[a-f0-9]{8}$/u.test(runId)) throw new Error('COS 测试批次无效')
  return FINAL_COS_PREFIX + 'qa-shared/' + runId + '/'
}

function fingerprint(fields: string[]) {
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex').slice(0, 32)
}

type Owner =
  | RuntimeStorageCleanupFixture['versions'][number]
  | RuntimeStorageCleanupFixture['uploads'][number]

function validateOwner(options: ExpectedScope, row: Owner) {
  if (
    options.clientId !== row.client_id ||
    options.environment !== row.environment ||
    options.tenantId !== row.tenant_id ||
    !options.namespaces.includes(row.owner_namespace) ||
    !options.fileNames.includes(row.file_name)
  )
    throw new Error('COS 登记项不属于本次联调')
  return fingerprint([options.clientId, options.environment, options.tenantId, row.owner_namespace])
}

const objectFormat =
  /^cos\/([a-f0-9]{32})\/([a-f0-9]{32})\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/([a-f0-9]{64})$/u

// Only immutable objects are remote for the proxy path. Its unfinished parts are local.
export function retainedCosManifest(options: ExpectedScope, fixture: RuntimeStorageCleanupFixture) {
  const prefix = cosTestPrefix(options.runId)
  const destination = fingerprint([options.bucket, options.region, prefix.slice(0, -1)])
  const keys = new Set<string>()
  for (const row of [...fixture.versions, ...fixture.uploads]) {
    const scope = validateOwner(options, row)
    const key = 'promoted_object_key' in row ? row.promoted_object_key : row.object_key
    if (key === null) continue
    const digest = 'promoted_sha256' in row ? row.promoted_sha256 : row.sha256
    const match = objectFormat.exec(key)
    if (!match || match[1] !== destination || match[2] !== scope || match[3] !== digest) {
      throw new Error('COS 登记项的位置、作用域或摘要不匹配')
    }
    keys.add(prefix + key)
  }
  return {
    runId: options.runId,
    prefix,
    mode: 'retain',
    versions: fixture.versions.length,
    objectKeys: [...keys].sort(),
  }
}
