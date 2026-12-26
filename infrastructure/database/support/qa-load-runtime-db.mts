import { Pool } from 'pg'

export type RuntimeTableCounts = {
  executions: number
  queueEntries: number
  queueEntriesTotal: number
  observabilityRecords: number
  observabilityTotal: number
  holdsActive: number
  holdsReleased: number
  assetVersions: number
  assetUploads: number
  assetWrites: number
  storageGrants: number
  platformRecords: number
}

export type RuntimeQueueRow = {
  executionId: string
  executionStatus: string
  operation: string
  queue: string
  provider: string
  status: string
  memoryBytes: number
  tempDiskBytes: number
  reservedMemoryBytes: number
  reservedTempDiskBytes: number
  enqueuedAt: string
  startedAt: string | null
  releasedAt: string | null
  deadlineAt: string | null
  queueDeadlineAt: string | null
  timeoutMs: number | null
}

export type RuntimeExecutionRow = {
  id: string
  status: string
  assetVersionId: string
  operation: string
  idempotencyKey: string
  sourceSha256: string
  errorCode: string | null
  errorRetryable: boolean | null
  errorTraceId: string | null
  cancelRequested: boolean
  terminalAt: string | null
}

export type RuntimeResidualCounts = {
  queueEntries: number
  observabilityRecords: number
  queueEntriesTotal: number
  observabilityTotal: number
}

export type RuntimeObservabilityRow = {
  operation: string
  statusCode: number
  durationMs: number
  category: string
}

export type ResidualCleanup = {
  queueEntriesDeleted: number
  observabilityDeleted: number
}

function num(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function iso(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString()
  return typeof value === 'string' ? value : null
}

function parseErrorJson(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(value)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

function executionRowOf(row: Record<string, unknown>): RuntimeExecutionRow {
  const error = parseErrorJson(row.error_json)
  return {
    id: String(row.id),
    status: String(row.status),
    assetVersionId: String(row.asset_version_id),
    operation: String(row.operation),
    idempotencyKey: String(row.idempotency_key),
    sourceSha256: String(row.source_sha256),
    errorCode: typeof error?.code === 'string' ? error.code : null,
    errorRetryable: typeof error?.retryable === 'boolean' ? error.retryable : null,
    errorTraceId: typeof error?.traceId === 'string' ? error.traceId : null,
    cancelRequested: row.cancel_requested === true,
    terminalAt: iso(row.terminal_at),
  }
}

export class RuntimeDb {
  private readonly pool: Pool
  readonly url: string

  private constructor(pool: Pool, url: string) {
    this.pool = pool
    this.url = url
  }

  static async connect(url: string): Promise<RuntimeDb> {
    // 回收后并行读取执行、队列和预留状态。独立借用连接，避免同一客户端重叠查询。
    const pool = new Pool({ connectionString: url, max: 3 })
    try {
      const probe = await pool.connect()
      probe.release()
      return new RuntimeDb(pool, url)
    } catch (error) {
      await pool.end()
      throw error
    }
  }

  async query<T extends Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const result = await this.pool.query<T>(sql, params)
    return result.rows
  }

  async counts(prefix: string): Promise<RuntimeTableCounts> {
    const rows = await this.query<Record<string, unknown>>(
      `SELECT
        (SELECT count(*) FROM platform.media_executions WHERE starts_with(owner_namespace, $1)) AS executions,
        (SELECT count(*) FROM platform.execution_queue_entries q
           JOIN platform.media_executions e ON e.id = q.execution_id
          WHERE starts_with(e.owner_namespace, $1)) AS queue_entries,
        (SELECT count(*) FROM platform.execution_queue_entries) AS queue_entries_total,
        (SELECT count(*) FROM platform.observability_records WHERE starts_with(owner_namespace, $1)) AS observability_records,
        (SELECT count(*) FROM platform.observability_records) AS observability_total,
        (SELECT count(*) FROM platform.asset_ref_holds WHERE starts_with(owner_namespace, $1) AND state = 'active') AS holds_active,
        (SELECT count(*) FROM platform.asset_ref_holds WHERE starts_with(owner_namespace, $1) AND state = 'released') AS holds_released,
        (SELECT count(*) FROM platform.asset_versions WHERE starts_with(owner_namespace, $1)) AS asset_versions,
        (SELECT count(*) FROM platform.asset_uploads WHERE starts_with(owner_namespace, $1)) AS asset_uploads,
        (SELECT count(*) FROM platform.asset_writes WHERE starts_with(owner_namespace, $1)) AS asset_writes,
        (SELECT count(*) FROM platform.storage_grants WHERE starts_with(owner_namespace, $1)) AS storage_grants,
        (SELECT count(*) FROM platform.platform_record) AS platform_records`,
      [prefix],
    )
    const row = rows[0] ?? {}
    return {
      executions: num(row.executions),
      queueEntries: num(row.queue_entries),
      queueEntriesTotal: num(row.queue_entries_total),
      observabilityRecords: num(row.observability_records),
      observabilityTotal: num(row.observability_total),
      holdsActive: num(row.holds_active),
      holdsReleased: num(row.holds_released),
      assetVersions: num(row.asset_versions),
      assetUploads: num(row.asset_uploads),
      assetWrites: num(row.asset_writes),
      storageGrants: num(row.storage_grants),
      platformRecords: num(row.platform_records),
    }
  }

  async queueRows(prefix: string): Promise<RuntimeQueueRow[]> {
    const rows = await this.query<Record<string, unknown>>(
      `SELECT q.execution_id, e.status AS execution_status, e.operation, q.queue, q.provider, q.status,
              q.memory_bytes, q.temp_disk_bytes, q.reserved_memory_bytes, q.reserved_temp_disk_bytes,
              q.enqueued_at, q.started_at, q.released_at, q.deadline_at, q.queue_deadline_at, q.timeout_ms
         FROM platform.execution_queue_entries q
         JOIN platform.media_executions e ON e.id = q.execution_id
        WHERE starts_with(e.owner_namespace, $1)
        ORDER BY q.enqueued_seq`,
      [prefix],
    )
    return rows.map((row) => ({
      executionId: String(row.execution_id),
      executionStatus: String(row.execution_status),
      operation: String(row.operation),
      queue: String(row.queue),
      provider: String(row.provider),
      status: String(row.status),
      memoryBytes: num(row.memory_bytes),
      tempDiskBytes: num(row.temp_disk_bytes),
      reservedMemoryBytes: num(row.reserved_memory_bytes),
      reservedTempDiskBytes: num(row.reserved_temp_disk_bytes),
      enqueuedAt: iso(row.enqueued_at) ?? '',
      startedAt: iso(row.started_at),
      releasedAt: iso(row.released_at),
      deadlineAt: iso(row.deadline_at),
      queueDeadlineAt: iso(row.queue_deadline_at),
      timeoutMs: row.timeout_ms === null || row.timeout_ms === undefined ? null : num(row.timeout_ms),
    }))
  }

  async executionRows(prefix: string): Promise<RuntimeExecutionRow[]> {
    const rows = await this.query<Record<string, unknown>>(
      `SELECT id, status, asset_version_id, operation, idempotency_key, source_sha256, error_json,
              cancel_requested, terminal_at
         FROM platform.media_executions
        WHERE starts_with(owner_namespace, $1)
        ORDER BY created_at`,
      [prefix],
    )
    return rows.map(executionRowOf)
  }

  async observabilityRows(prefix: string): Promise<RuntimeObservabilityRow[]> {
    const rows = await this.query<Record<string, unknown>>(
      `SELECT operation, status_code, duration_ms, category
         FROM platform.observability_records
        WHERE starts_with(owner_namespace, $1)
        ORDER BY created_at`,
      [prefix],
    )
    return rows.map((row) => ({
      operation: String(row.operation),
      statusCode: num(row.status_code),
      durationMs: num(row.duration_ms),
      category: String(row.category),
    }))
  }

  async activeQueueReservation(): Promise<{ count: number; tempDiskBytes: number; memoryBytes: number }> {
    const rows = await this.query<Record<string, unknown>>(
      `SELECT count(*) AS count,
              coalesce(sum(temp_disk_bytes), 0) AS temp_disk,
              coalesce(sum(memory_bytes), 0) AS memory
         FROM platform.execution_queue_entries WHERE status = 'active'`,
    )
    const row = rows[0] ?? {}
    return { count: num(row.count), tempDiskBytes: num(row.temp_disk), memoryBytes: num(row.memory) }
  }

  async residualAfterRuntimeCleanup(
    executionIds: readonly string[],
    prefix: string,
  ): Promise<RuntimeResidualCounts> {
    const rows = await this.query<Record<string, unknown>>(
      `SELECT
        (SELECT count(*) FROM platform.execution_queue_entries
          WHERE execution_id = ANY($1::text[])) AS queue_entries,
        (SELECT count(*) FROM platform.observability_records
          WHERE starts_with(owner_namespace, $2)) AS observability_records,
        (SELECT count(*) FROM platform.execution_queue_entries) AS queue_entries_total,
        (SELECT count(*) FROM platform.observability_records) AS observability_total`,
      [Array.from(executionIds), prefix],
    )
    const row = rows[0] ?? {}
    return {
      queueEntries: num(row.queue_entries),
      observabilityRecords: num(row.observability_records),
      queueEntriesTotal: num(row.queue_entries_total),
      observabilityTotal: num(row.observability_total),
    }
  }

  async executionIds(prefix: string): Promise<string[]> {
    const rows = await this.query<Record<string, unknown>>(
      'SELECT id FROM platform.media_executions WHERE starts_with(owner_namespace, $1)',
      [prefix],
    )
    return rows.map((row) => String(row.id))
  }

  async cleanupResidual(prefix: string, executionIds: readonly string[]): Promise<ResidualCleanup> {
    const queue =
      executionIds.length === 0
        ? { rowCount: 0 }
        : await this.pool.query(
            'DELETE FROM platform.execution_queue_entries WHERE execution_id = ANY($1::text[])',
            [executionIds],
          )
    const observability = await this.pool.query(
      'DELETE FROM platform.observability_records WHERE starts_with(owner_namespace, $1)',
      [prefix],
    )
    return {
      queueEntriesDeleted: queue.rowCount ?? 0,
      observabilityDeleted: observability.rowCount ?? 0,
    }
  }

  async close(): Promise<void> {
    await this.pool.end().catch(() => undefined)
  }
}
