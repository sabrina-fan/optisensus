import { IntegrationError, isRecord, type JsonRecord } from './safety.mts'

const REMAINING_KEYS = ['executions', 'platformRecords', 'storageRows', 'files', 'redisKeys'] as const
const DELETED_KEYS = ['records', 'storageRows', 'files', 'redisKeys'] as const
const DIGEST_KEYS = [
  'queuePrefix',
  'namespacePrefix',
  'objectPrefix',
  'recordPrefix',
  'storageRoot',
  'tmpDir',
] as const

function recordOf(value: unknown): JsonRecord {
  return isRecord(value) ? value : {}
}

function num(record: JsonRecord, key: string): number {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : -1
}

function stable(value: unknown): string {
  return JSON.stringify(value ?? null)
}

export function assertIdempotentPrepare(first: JsonRecord, second: JsonRecord): JsonRecord {
  const secondBusiness = recordOf(second.business)
  const firstRuntime = recordOf(first.runtime)
  const secondRuntime = recordOf(second.runtime)
  const reused = secondRuntime.reused === true
  const createdAuthUsers = num(secondBusiness, 'createdAuthUsers')
  const createdTotal = num(secondBusiness, 'createdTotal')
  const countsUnchanged =
    stable(secondBusiness.countsBefore) === stable(secondBusiness.countsAfter) &&
    createdAuthUsers === 0 &&
    createdTotal === 0
  const portsStable = stable(first.servicePorts) === stable(second.servicePorts)
  const databaseStable = first.databaseName === second.databaseName
  const runtimeStable = DIGEST_KEYS.every((key) => firstRuntime[key] === secondRuntime[key])
  const ok = reused && countsUnchanged && portsStable && databaseStable && runtimeStable
  if (!ok) {
    throw new IntegrationError(
      'IDEMPOTENCY_FAILED',
      `${String(second.testRunId)} 重跑未复用已有数据：reused=${String(reused)} countsUnchanged=${String(countsUnchanged)}`,
    )
  }
  return {
    testRunId: second.testRunId,
    reused,
    firstRuntimeReused: firstRuntime.reused === true,
    createdAuthUsers,
    createdTotal,
    createdRows: recordOf(secondBusiness.createdRows),
    countsUnchanged,
    countsAfter: recordOf(secondBusiness.countsAfter),
    portsStable,
    databaseStable,
    runtimeStable,
    databaseName: second.databaseName,
  }
}

export function inspectSummary(inspect: JsonRecord): JsonRecord {
  const business = recordOf(inspect.business)
  const runtime = recordOf(inspect.runtime)
  const remaining = recordOf(runtime.remaining)
  const controls = recordOf(inspect.controls)
  const remainingOut: JsonRecord = {}
  for (const key of REMAINING_KEYS) remainingOut[key] = num(remaining, key)
  return {
    testRunId: inspect.testRunId,
    databaseExists: business.databaseExists === true,
    controlsPass: controls.pass === true,
    runtimeCleaned: runtime.cleaned === true,
    runtimeStatus: runtime.status ?? null,
    remaining: remainingOut,
    storageFiles: num(inspect, 'storageFiles'),
    tmpFiles: num(inspect, 'tmpFiles'),
    started: inspect.started === true,
  }
}

function issue(resource: string, message: string): JsonRecord {
  return { resource, message }
}

export function intactInspectIssues(label: string, summary: JsonRecord): JsonRecord[] {
  const out: JsonRecord[] = []
  if (summary.databaseExists !== true)
    out.push(issue(`${label}.business.database`, '业务测试数据库或夹具数据未保留'))
  if (summary.controlsPass !== true) out.push(issue(`${label}.controls`, '非测试对照记录未保留'))
  if (summary.runtimeCleaned === true) out.push(issue(`${label}.runtime.cleaned`, '运行在清理前已被标记清理'))
  const remaining = recordOf(summary.remaining)
  for (const key of REMAINING_KEYS) {
    if (num(remaining, key) <= 0)
      out.push(issue(`${label}.runtime.remaining.${key}`, '清理前缺少本次运行数据'))
  }
  return out
}

export function cleanedInspectIssues(label: string, summary: JsonRecord): JsonRecord[] {
  const out: JsonRecord[] = []
  if (summary.databaseExists !== false) out.push(issue(`${label}.business.database`, '业务测试数据库仍存在'))
  if (summary.controlsPass !== true) out.push(issue(`${label}.controls`, '非测试对照记录未保留'))
  if (summary.runtimeCleaned !== true) out.push(issue(`${label}.runtime.cleaned`, '运行清单未标记已清理'))
  const remaining = recordOf(summary.remaining)
  for (const key of REMAINING_KEYS) {
    if (num(remaining, key) !== 0) out.push(issue(`${label}.remaining.${key}`, '清理后仍有残留'))
  }
  if (num(summary, 'storageFiles') !== 0 || num(summary, 'tmpFiles') !== 0) {
    out.push(issue(`${label}.files`, '工作区对象或临时文件目录仍存在'))
  }
  return out
}

function deletedIssues(label: string, result: JsonRecord, second: boolean): JsonRecord[] {
  const out: JsonRecord[] = []
  const deleted = recordOf(result.deleted)
  const runtimeDeleted = recordOf(deleted.runtime)
  for (const key of DELETED_KEYS) {
    const value = num(runtimeDeleted, key)
    if (second && value !== 0) out.push(issue(`${label}.deleted.${key}`, '重复清理仍报告删除数量'))
    if (!second && value <= 0) out.push(issue(`${label}.deleted.${key}`, '首次清理未报告删除数量'))
  }
  const dropped = deleted.businessDatabaseDropped === true
  if (!second && !dropped)
    out.push(issue(`${label}.deleted.businessDatabase`, '首次清理未删除业务测试数据库'))
  if (second && dropped) out.push(issue(`${label}.deleted.businessDatabase`, '重复清理仍报告删除业务数据库'))
  return out
}

function remainingIssues(label: string, result: JsonRecord): JsonRecord[] {
  const out: JsonRecord[] = []
  const remaining = recordOf(result.remaining)
  const runtime = recordOf(remaining.runtime)
  for (const key of REMAINING_KEYS) {
    if (num(runtime, key) !== 0) out.push(issue(`${label}.remaining.runtime.${key}`, '清理结果仍有中台残留'))
  }
  if (remaining.businessDatabaseExists !== false)
    out.push(issue(`${label}.remaining.business`, '清理结果仍报告业务数据库存在'))
  if (remaining.controlsPass !== true)
    out.push(issue(`${label}.remaining.controls`, '清理结果未确认对照记录保留'))
  const controls = recordOf(result.controls)
  if (controls.pass !== true) out.push(issue(`${label}.controls`, '清理响应未确认对照记录保留'))
  return out
}

function failureListIssues(label: string, result: JsonRecord): JsonRecord[] {
  const out: JsonRecord[] = []
  if (result.status !== 'ok') out.push(issue(`${label}.status`, '清理状态不是 ok'))
  const failures = Array.isArray(result.failures) ? result.failures : []
  if (failures.length > 0) out.push(issue(`${label}.failures`, `清理失败清单非空（${failures.length} 项）`))
  return out
}

function alreadyIssues(label: string, result: JsonRecord, second: boolean): JsonRecord[] {
  const out: JsonRecord[] = []
  const already = result.alreadyClean === true
  if (already !== second) out.push(issue(`${label}.alreadyClean`, '重复清理标记与预期不符'))
  const business = recordOf(result.businessDatabase)
  if (second && business.alreadyAbsent !== true) {
    out.push(issue(`${label}.business.alreadyAbsent`, '重复清理未确认业务数据库已不存在'))
  }
  if (!second && business.dropped !== true) {
    out.push(issue(`${label}.business.dropped`, '首次清理未确认删除业务数据库'))
  }
  return out
}

function runtimeAlreadyIssues(label: string, result: JsonRecord, second: boolean): JsonRecord[] {
  const flag = recordOf(result.runtime).cleanupAlreadyClean
  if (second && flag !== true)
    return [issue(`${label}.runtime.cleanupAlreadyClean`, '重复清理未返回已清理状态')]
  if (!second && flag !== false)
    return [issue(`${label}.runtime.cleanupAlreadyClean`, '首次清理不应标记为已清理')]
  return []
}

export function cleanupIssues(label: string, result: JsonRecord, second: boolean): JsonRecord[] {
  return [
    ...failureListIssues(label, result),
    ...alreadyIssues(label, result, second),
    ...deletedIssues(label, result, second),
    ...remainingIssues(label, result),
    ...runtimeAlreadyIssues(label, result, second),
  ]
}
