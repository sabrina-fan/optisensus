import assert from 'node:assert/strict'
import { connectGeneratedClient, type ConnectedBusinessClient } from '../src/index.mts'

export type ReadbackRow = Record<string, unknown>

export type ImportScopeReadback = {
  workspaceId: string
  ownerNamespace: string
  workbench: string
}

export type AssetScopeReadback = {
  workspaceId: string
  ownerNamespace: string
}

function plainRow(row: object): ReadbackRow {
  const result: ReadbackRow = {}
  for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
    if (value instanceof Date) result[key] = value.toISOString()
    else if (typeof value === 'bigint') result[key] = Number(value)
    else result[key] = value
  }
  return result
}

async function withBusinessClient<T>(
  url: string,
  action: (client: ConnectedBusinessClient) => Promise<T>,
): Promise<T> {
  const client = await connectGeneratedClient('business', url)
  try {
    return await action(client)
  } finally {
    await client.$disconnect().catch(() => undefined)
  }
}

export function readbackImportPreflightById(
  importsUrl: string,
  preflightId: string,
): Promise<ReadbackRow | null> {
  assert.ok(importsUrl, '需要历史工程导入数据库连接')
  return withBusinessClient(importsUrl, async (client) => {
    const row = await client.importPreflight.findFirst({ where: { id: preflightId } })
    return row ? plainRow(row) : null
  })
}

export function readbackImportPreflightsInScope(
  importsUrl: string,
  scope: ImportScopeReadback,
): Promise<ReadbackRow[]> {
  assert.ok(importsUrl, '需要历史工程导入数据库连接')
  return withBusinessClient(importsUrl, async (client) => {
    const rows = await client.importPreflight.findMany({
      where: scope,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
    return rows.map(plainRow)
  })
}

export function readbackProjectImportsInScope(
  importsUrl: string,
  scope: ImportScopeReadback,
): Promise<ReadbackRow[]> {
  assert.ok(importsUrl, '需要历史工程导入数据库连接')
  return withBusinessClient(importsUrl, async (client) => {
    const rows = await client.projectImport.findMany({
      where: scope,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
    return rows.map(plainRow)
  })
}

export function readbackAssetTablesInScope(
  assetsUrl: string,
  scope: AssetScopeReadback,
): Promise<{ assets: ReadbackRow[]; links: ReadbackRow[]; references: ReadbackRow[] }> {
  assert.ok(assetsUrl, '需要素材数据库连接')
  return withBusinessClient(assetsUrl, async (client) => {
    const where = { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace }
    const [assets, links, references] = await Promise.all([
      client.asset.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      client.assetVersionLink.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      client.assetReference.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    ])
    return {
      assets: assets.map(plainRow),
      links: links.map(plainRow),
      references: references.map(plainRow),
    }
  })
}
