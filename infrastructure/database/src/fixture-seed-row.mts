import { businessDbNull } from './prisma.mts'
import type { OwnedTable } from './roles.mts'

type Row = Record<string, unknown>

function nullFields(data: Row, keys: readonly string[], dbNull: unknown): Row {
  const fields: Row = {}
  for (const key of keys) if (data[key] === null) fields[key] = dbNull
  return fields
}

export async function seedRow(entry: OwnedTable, data: Row): Promise<Row> {
  if (entry.schema !== 'business') return data
  if (entry.table === 'remake_frame_bases') {
    const dbNull = await businessDbNull()
    return { ...data, ...nullFields(data, ['resultJson', 'errorJson'], dbNull) }
  }
  if (entry.table === 'project_script_drafts') {
    const dbNull = await businessDbNull()
    return { ...data, ...nullFields(data, ['originalJson', 'correctedJson', 'errorJson'], dbNull) }
  }
  return data
}
