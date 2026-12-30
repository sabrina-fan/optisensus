import type { OwnedTable } from './role-types.mts'
import { businessDbNull, clientForRole, type RuntimeDatabase } from './prisma.mts'
import { OWNERSHIP } from './roles.mts'

type Row = Record<string, unknown>
type Seeder = {
  create(args: { data: Row }): Promise<unknown>
}

const NULL_FIELDS_BY_TABLE: Record<string, readonly string[]> = {
  hypit_build_runs: ['proof', 'output'],
  budget_reservations: ['metadata'],
  text_usage_orders: ['usage'],
  ledger_entries: ['reviewAction'],
  remake_frame_bases: ['resultJson', 'errorJson'],
  depth_jobs: ['resultJson', 'errorJson', 'writebackJson'],
  image_workflow_items: ['invocationMetaJson', 'resultJson', 'errorJson'],
  project_script_drafts: ['originalJson', 'correctedJson', 'errorJson'],
  jm_tasks: ['timing', 'paceProfile', 'paceAnalysis', 'tailFrameState', 'generationState', 'tourSettings'],
  jm_tour_operations: ['beforeSnapshot'],
  jm_pace_measurements: ['evidence'],
  agent_evaluation_cases: ['document'],
  book_creation_runs: ['model', 'billing', 'confirmation', 'render'],
  book_creation_batches: [],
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
  const nullFields = NULL_FIELDS_BY_TABLE[entry.table]
  if (entry.schema !== 'business' || nullFields === undefined) return data
  const dbNull = await businessDbNull()
  const replacements = nullFields
    .filter((field) => data[field] === null)
    .map((field) => [field, dbNull] as const)
  return { ...data, ...Object.fromEntries(replacements) }
}

export async function seedSyntheticRows(db: RuntimeDatabase, rows: Record<string, Row[]>): Promise<void> {
  for (const entry of OWNERSHIP) {
    const seeder = seederOf(clientForRole(db, entry.role), entry.delegate)
    for (const data of rows[`${entry.schema}.${entry.table}`] ?? []) {
      await seeder.create({ data: await seedRow(entry, data) })
    }
  }
}
