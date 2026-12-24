import { createHash } from 'node:crypto'
import { Client, escapeIdentifier } from 'pg'
import { OWNERSHIP, type OwnedTable } from './roles.mts'
import { databaseAdminUrl } from './urls.mts'

export type TableSummary = {
  count: number
  digest: string
}

export type SpaceSummary = {
  database: string
  totalCount: number
  digest: string
  tables: Record<string, TableSummary>
}

function qualify(entry: OwnedTable): string {
  return `${escapeIdentifier(entry.schema)}.${escapeIdentifier(entry.table)}`
}

async function summarizeTable(client: Client, entry: OwnedTable): Promise<TableSummary> {
  const result = await client.query<{ count: number; snapshot: string }>(
    `SELECT count(*)::int AS count, coalesce(jsonb_agg(to_jsonb(t) ORDER BY t."id"), '[]'::jsonb)::text AS snapshot FROM ${qualify(entry)} AS t`,
  )
  const row = result.rows[0]
  if (row === undefined) throw new Error(`无法汇总表 ${entry.schema}.${entry.table}`)
  return {
    count: row.count,
    digest: createHash('sha256').update(row.snapshot).digest('hex'),
  }
}

export async function summarizeSpace(adminUrl: string, database: string): Promise<SpaceSummary> {
  const client = new Client({ connectionString: databaseAdminUrl(adminUrl, database) })
  await client.connect()
  try {
    await client.query("SET TIME ZONE 'UTC'")
    const tables: Record<string, TableSummary> = {}
    const overall = createHash('sha256')
    let totalCount = 0
    for (const entry of OWNERSHIP) {
      const summary = await summarizeTable(client, entry)
      const key = `${entry.schema}.${entry.table}`
      tables[key] = summary
      totalCount += summary.count
      overall.update(`${key}:${summary.count}:${summary.digest}\n`)
    }
    return { database, totalCount, digest: overall.digest('hex'), tables }
  } finally {
    await client.end()
  }
}
