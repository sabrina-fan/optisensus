import { Client } from 'pg'

async function withAdmin<T>(adminUrl: string, run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: adminUrl })
  await client.connect()
  try {
    return await run(client)
  } finally {
    await client.end()
  }
}

export function adminSqlExecute(
  adminUrl: string,
  sql: string,
  params: readonly unknown[] = [],
): Promise<number> {
  return withAdmin(adminUrl, async (client) => {
    const result = await client.query(sql, [...params])
    return result.rowCount ?? 0
  })
}

export function adminSqlSelect<T extends Record<string, unknown>>(
  adminUrl: string,
  sql: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  return withAdmin(adminUrl, async (client) => {
    const result = await client.query<T>(sql, [...params])
    return result.rows
  })
}
