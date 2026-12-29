import type { DatabaseSync } from 'node:sqlite'

export function sqliteMainTables(db: DatabaseSync): Set<string> {
  const rows = db.prepare('PRAGMA table_list').all() as {
    schema?: unknown
    type?: unknown
    name?: unknown
  }[]
  return new Set(
    rows
      .filter((row) => row.schema === 'main' && row.type === 'table')
      .map((row) => row.name)
      .filter((name): name is string => typeof name === 'string'),
  )
}
