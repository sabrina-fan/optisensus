import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  adminSqlExecute,
  adminSqlSelect,
  type RolePasswords,
} from '../../../infrastructure/database/src/index.mts'
import { readRuntimeManifest } from './runtime-files.mts'
import { invokeRuntimeCli } from './runtime-cli.mts'
import { RedisConnection } from './redis.mts'
import { inspectBusinessPresence, type BusinessPresence } from './fixtures.mts'
import { assertPathInside, isRecord, type JsonRecord } from './safety.mts'

export type ControlInput = {
  runId: string
  workspace: string
  adminUrl: string
  redisUrl: string
  runtimeRoot: string
}

export type ControlCheck = {
  postgres: { present: boolean; note: string | null }
  redis: { present: boolean; value: string | null }
  file: { present: boolean; content: string | null }
  runtimeRecord: { present: boolean; key: string }
  pass: boolean
}

function controlFilePath(workspace: string, runId: string): string {
  return resolve(workspace, 'control', `keep-${runId}.txt`)
}

function controlRedisKey(runId: string): string {
  return `control:keep:${runId}`
}

function controlRuntimeKey(runId: string): string {
  return `control:keep:${runId}`
}

function controlValue(runId: string): string {
  return `keep:${runId}`
}

async function ensurePostgresControl(adminUrl: string, runId: string): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    'CREATE TABLE IF NOT EXISTS integration_control_keep (run_id text PRIMARY KEY, note text NOT NULL)',
  )
  await adminSqlExecute(
    adminUrl,
    'INSERT INTO integration_control_keep (run_id, note) VALUES ($1, $2) ON CONFLICT (run_id) DO UPDATE SET note = EXCLUDED.note',
    [runId, controlValue(runId)],
  )
}

async function ensureControlFile(workspace: string, runId: string): Promise<void> {
  const path = controlFilePath(workspace, runId)
  await mkdir(resolve(workspace, 'control'), { recursive: true, mode: 0o700 })
  await writeFile(path, `${controlValue(runId)}\n`, { encoding: 'utf8', mode: 0o600 })
  await chmod(path, 0o600)
}

async function ensureRedisControl(redisUrl: string, runId: string): Promise<void> {
  const connection = await RedisConnection.connect(redisUrl)
  try {
    await connection.command('SET', controlRedisKey(runId), controlValue(runId))
  } finally {
    connection.close()
  }
}

async function ensureRuntimeControl(input: ControlInput): Promise<void> {
  await invokeRuntimeCli({
    runtimeRoot: input.runtimeRoot,
    workspace: input.workspace,
    runId: input.runId,
    command: 'control',
    adminUrl: input.adminUrl,
    redisUrl: input.redisUrl,
    key: controlRuntimeKey(input.runId),
    value: controlValue(input.runId),
  })
}

export async function ensureBatchControls(input: ControlInput): Promise<JsonRecord> {
  const marker = controlValue(input.runId)
  await ensurePostgresControl(input.adminUrl, input.runId)
  await ensureControlFile(input.workspace, input.runId)
  await ensureRedisControl(input.redisUrl, input.runId)
  await ensureRuntimeControl(input)
  return {
    status: 'ok',
    reference: marker,
    postgresTable: 'integration_control_keep',
    postgresRow: input.runId,
    redisKey: controlRedisKey(input.runId),
    file: `control/keep-${input.runId}.txt`,
    runtimeRecord: controlRuntimeKey(input.runId),
  }
}

async function checkPostgresControl(adminUrl: string, runId: string): Promise<ControlCheck['postgres']> {
  const exists = await adminSqlSelect(
    adminUrl,
    "SELECT table_name FROM information_schema.tables WHERE table_name = 'integration_control_keep'",
  )
  if (exists.length === 0) return { present: false, note: null }
  const rows = await adminSqlSelect<{ note: string }>(
    adminUrl,
    'SELECT note FROM integration_control_keep WHERE run_id = $1',
    [runId],
  )
  const note = rows[0]?.note ?? null
  return { present: note !== null, note }
}

async function checkRedisControl(redisUrl: string, runId: string): Promise<ControlCheck['redis']> {
  const connection = await RedisConnection.connect(redisUrl)
  try {
    const value = await connection.command('GET', controlRedisKey(runId))
    return { present: typeof value === 'string', value: typeof value === 'string' ? value : null }
  } finally {
    connection.close()
  }
}

async function checkControlFile(workspace: string, runId: string): Promise<ControlCheck['file']> {
  const path = controlFilePath(workspace, runId)
  try {
    const info = await stat(path)
    if ((info.mode & 0o077) !== 0) return { present: false, content: null }
    const content = (await readFile(path, 'utf8')).trim()
    return { present: true, content }
  } catch {
    return { present: false, content: null }
  }
}

async function checkRuntimeControl(input: ControlInput): Promise<ControlCheck['runtimeRecord']> {
  const key = controlRuntimeKey(input.runId)
  const result = await invokeRuntimeCli({
    runtimeRoot: input.runtimeRoot,
    workspace: input.workspace,
    runId: input.runId,
    command: 'inspect',
    adminUrl: input.adminUrl,
    redisUrl: input.redisUrl,
  })
  const records = Array.isArray(result.controlRecords) ? result.controlRecords : []
  return { present: records.map(String).includes(key), key }
}

export async function verifyControlsPreserved(input: ControlInput): Promise<ControlCheck> {
  const expected = controlValue(input.runId)
  const postgres = await checkPostgresControl(input.adminUrl, input.runId)
  const redis = await checkRedisControl(input.redisUrl, input.runId)
  const file = await checkControlFile(input.workspace, input.runId)
  const runtimeRecord = await checkRuntimeControl(input)
  const pass =
    postgres.present &&
    postgres.note === expected &&
    redis.present &&
    redis.value === expected &&
    file.present &&
    file.content === expected &&
    runtimeRecord.present
  return { postgres, redis, file, runtimeRecord, pass }
}

async function countFiles(path: string): Promise<number> {
  const { readdir } = await import('node:fs/promises')
  let entries
  try {
    entries = await readdir(path, { withFileTypes: true })
  } catch {
    return 0
  }
  let total = 0
  for (const entry of entries) {
    const child = resolve(path, entry.name)
    if (entry.isDirectory()) total += await countFiles(child)
    else if (entry.isFile()) total += 1
  }
  return total
}

export type BatchPresence = {
  runtime: JsonRecord
  business: BusinessPresence
  storageFiles: number
  tmpFiles: number
  controls: ControlCheck
}

export async function inspectBatchPresence(
  input: ControlInput,
  rolePasswords: RolePasswords,
  databaseName: string,
): Promise<BatchPresence> {
  const manifest = await readRuntimeManifest(input.workspace, input.runId)
  const storageRoot = assertPathInside(
    input.workspace,
    resolve(input.workspace, manifest.storageRoot),
    'PATH_ESCAPE',
    '中台对象目录越出工作区',
  )
  const tmpDir = assertPathInside(
    input.workspace,
    resolve(input.workspace, manifest.tmpDir),
    'PATH_ESCAPE',
    '中台临时目录越出工作区',
  )
  const runtime = await invokeRuntimeCli({
    runtimeRoot: input.runtimeRoot,
    workspace: input.workspace,
    runId: input.runId,
    command: 'inspect',
    adminUrl: input.adminUrl,
    redisUrl: input.redisUrl,
  })
  const business = await inspectBusinessPresence(input.adminUrl, rolePasswords, databaseName)
  const controls = await verifyControlsPreserved(input)
  const runtimeRecord = isRecord(runtime) ? runtime : {}
  return {
    runtime: runtimeRecord,
    business,
    storageFiles: await countFiles(storageRoot),
    tmpFiles: await countFiles(tmpDir),
    controls,
  }
}
