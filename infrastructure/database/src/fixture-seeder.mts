import type { OwnedTable } from './role-types.mts'
import { businessDbNull, clientForRole, type RuntimeDatabase } from './prisma.mts'
import { OWNERSHIP } from './roles.mts'

type Row = Record<string, unknown>
type Seeder = {
  create(args: { data: Row }): Promise<unknown>
}

function seederOf(client: object, name: string): Seeder {
  const candidate = (client as Record<string, unknown>)[name]
  if (
    typeof candidate !== 'object' ||
    candidate === null ||
    typeof (candidate as { create?: unknown }).create !== 'function'
  ) {
    throw new Error(`Prisma 客户端缺少模型委托 ${name}`)
  }
  return candidate as Seeder
}

async function seedRow(entry: OwnedTable, data: Row): Promise<Row> {
  if (entry.schema !== 'business') return data
  if (entry.table !== 'remake_frame_bases' && entry.table !== 'depth_jobs') return data
  const dbNull = await businessDbNull()
  return {
    ...data,
    ...(data.resultJson === null ? { resultJson: dbNull } : {}),
    ...(data.errorJson === null ? { errorJson: dbNull } : {}),
    ...(entry.table === 'depth_jobs' && data.writebackJson === null ? { writebackJson: dbNull } : {}),
  }
}

export async function seedSyntheticRows(db: RuntimeDatabase, rows: Record<string, Row[]>): Promise<void> {
  for (const entry of OWNERSHIP) {
    const seeder = seederOf(clientForRole(db, entry.role), entry.delegate)
    for (const data of rows[`${entry.schema}.${entry.table}`] ?? []) {
      await seeder.create({ data: await seedRow(entry, data) })
    }
  }
}
