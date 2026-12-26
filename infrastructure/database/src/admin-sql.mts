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

export type SqlExecResult<T extends Record<string, unknown> = Record<string, unknown>> = {
  rowCount: number
  rows: T[]
}

export type SqlExecutor = <T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params?: readonly unknown[],
) => Promise<SqlExecResult<T>>

export function adminSqlTransaction<T>(
  adminUrl: string,
  run: (execute: SqlExecutor) => Promise<T>,
): Promise<T> {
  return withAdmin(adminUrl, async (client) => {
    await client.query('BEGIN')
    try {
      const result = await run(
        async <R extends Record<string, unknown>>(sql: string, params: readonly unknown[] = []) => {
          const queried = await client.query(sql, [...params])
          return { rowCount: queried.rowCount ?? 0, rows: queried.rows as R[] }
        },
      )
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    }
  })
}
