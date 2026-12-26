import { adminSqlSelect, adminSqlTransaction, type SqlExecutor } from '../src/admin-sql.mts'

export type JmTaskInterleaveEdit = {
  taskId: string
  updatedAt?: string
  script?: string
  segments?: readonly Record<string, unknown>[]
}

export type JmTranscriptionSeed = {
  status: string
  platformTranscriptionId: string | null
  originalText: string | null
  rawText: string | null
  beforePunctuation: string | null
  segments: readonly Record<string, unknown>[]
  backups: readonly Record<string, unknown>[]
  progress: Record<string, unknown> | null
  error: Record<string, unknown> | null
  completedAt: string | null
}

export type JmTranscriptionInterleaveEdit = JmTaskInterleaveEdit & {
  transcription: JmTranscriptionSeed
}

// A second HTTP read alone does not guarantee that the save reached the draft table.
export async function waitForDraftLock(execute: SqlExecutor) {
  const deadline = Date.now() + 5000
  do {
    const gate = await execute(`SELECT 1 FROM pg_locks
      WHERE relation = 'business.jm_editor_drafts'::regclass
      AND NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`)
    if (gate.rowCount) return
  } while (Date.now() < deadline)
  throw new Error('未观察到保存操作等待当前事务的草稿表锁')
}

const waiterSql = `SELECT count(*)::int AS "waiters"
  FROM pg_stat_activity
  WHERE datname = current_database()
    AND pid <> pg_backend_pid()
    AND wait_event_type = 'Lock'
    AND state = 'active'
    AND (query ILIKE '%jm_tasks%' OR query ILIKE '%jm_transcriptions%')`

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForLockWaiters(
  adminUrl: string,
  expected: number,
  settled: () => number,
  total: number,
): Promise<number> {
  const deadline = Date.now() + 15_000
  let current = 0
  while (Date.now() < deadline) {
    const rows = await adminSqlSelect<{ waiters: number }>(adminUrl, waiterSql)
    current = Number(rows[0]?.waiters ?? 0)
    if (current >= expected) return current
    if (settled() >= total) {
      throw new Error(`并发操作在观察锁等待前已结束，期望 ${expected} 个等待，当前 ${current} 个`)
    }
    await delay(20)
  }
  throw new Error(`等待并发锁等待超时，期望 ${expected} 个等待，当前 ${current} 个`)
}

function updateTaskSql(edit: JmTaskInterleaveEdit): { sql: string; params: unknown[] } {
  return {
    sql: `UPDATE "business"."jm_tasks"
      SET script = COALESCE($2::text, script),
          segments = COALESCE($3::jsonb, segments),
          version = version + 1,
          updated_at = COALESCE($4::timestamp(3), now())
      WHERE id = $1
      RETURNING version`,
    params: [
      edit.taskId,
      edit.script ?? null,
      edit.segments === undefined ? null : JSON.stringify(edit.segments),
      edit.updatedAt ?? null,
    ],
  }
}

async function updateTaskWithin(execute: SqlExecutor, edit: JmTaskInterleaveEdit): Promise<number> {
  const statement = updateTaskSql(edit)
  const updated = await execute<{ version: number }>(statement.sql, statement.params)
  const version = Number(updated.rows[0]?.version)
  if (!Number.isFinite(version)) throw new Error(`任务不存在: ${edit.taskId}`)
  return version
}

async function updateTranscriptionWithin(
  execute: SqlExecutor,
  taskId: string,
  seed: JmTranscriptionSeed,
): Promise<void> {
  const updated = await execute(
    `UPDATE "business"."jm_transcriptions"
     SET status = $2,
         platform_transcription_id = $3,
         original_text = $4,
         raw_text = $5,
         before_punctuation = $6,
         segments = $7::jsonb,
         backups = $8::jsonb,
         progress = $9::jsonb,
         error = $10::jsonb,
         completed_at = $11::timestamp(3),
         updated_at = now()
     WHERE task_id = $1`,
    [
      taskId,
      seed.status,
      seed.platformTranscriptionId,
      seed.originalText,
      seed.rawText,
      seed.beforePunctuation,
      JSON.stringify(seed.segments),
      JSON.stringify(seed.backups),
      seed.progress === null ? null : JSON.stringify(seed.progress),
      seed.error === null ? null : JSON.stringify(seed.error),
      seed.completedAt,
    ],
  )
  if (updated.rowCount !== 1) throw new Error(`转写记录不存在: ${taskId}`)
}

async function interleave<T>(
  adminUrl: string,
  expectedWaiters: number,
  run: (execute: SqlExecutor, start: (operation: () => Promise<T>) => void) => Promise<void>,
): Promise<T> {
  let pending: Promise<T> | undefined
  let settled = 0
  await adminSqlTransaction(adminUrl, async (execute) => {
    await run(execute, (operation) => {
      pending = operation()
      pending.then(
        () => {
          settled += 1
        },
        () => {
          settled += 1
        },
      )
    })
    await waitForLockWaiters(adminUrl, expectedWaiters, () => settled, 1)
  })
  if (!pending) throw new Error('未启动并发操作')
  return pending
}

export async function interleaveJmTaskWrite<T>(
  adminUrl: string,
  edit: JmTaskInterleaveEdit | JmTranscriptionInterleaveEdit,
  operation: () => Promise<T>,
): Promise<{ taskVersion: number; result: T }> {
  let taskVersion = 0
  const result = await interleave<T>(adminUrl, 1, async (execute, start) => {
    taskVersion = await updateTaskWithin(execute, edit)
    if ('transcription' in edit) await updateTranscriptionWithin(execute, edit.taskId, edit.transcription)
    start(operation)
  })
  return { taskVersion, result }
}

export async function interleaveJmConcurrentStarts<T>(
  adminUrl: string,
  taskId: string,
  operations: readonly (() => Promise<T>)[],
): Promise<{ waiters: number; results: T[] }> {
  let waiters = 0
  let pending: Promise<T>[] = []
  let settled = 0
  await adminSqlTransaction(adminUrl, async (execute) => {
    const taskLock = await execute<{ id: string }>(
      `SELECT "id" FROM "business"."jm_tasks" WHERE "id" = $1 FOR UPDATE`,
      [taskId],
    )
    if (taskLock.rowCount !== 1) throw new Error(`任务不存在: ${taskId}`)
    const transcriptionLock = await execute<{ id: string }>(
      `SELECT "id" FROM "business"."jm_transcriptions" WHERE "task_id" = $1 FOR UPDATE`,
      [taskId],
    )
    if (transcriptionLock.rowCount !== 1) throw new Error(`转写记录不存在: ${taskId}`)
    pending = operations.map((operation) => {
      const started = operation()
      started.then(
        () => {
          settled += 1
        },
        () => {
          settled += 1
        },
      )
      return started
    })
    waiters = await waitForLockWaiters(adminUrl, operations.length, () => settled, operations.length)
  })
  return { waiters, results: await Promise.all(pending) }
}
