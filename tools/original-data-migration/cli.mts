#!/usr/bin/env node
import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { markdownOf } from './report-markdown.mts'
import type {
  LocalObjectStorePlatform as LocalObjectStorePlatformType,
  MigrationCommand,
  MigrationDeps,
  MigrationReport,
  MigrationScope,
} from '../../apps/api/src/original-migration/index.ts'

const {
  LocalObjectStorePlatform,
  assertMigrationPathsIsolated,
  probeMigrationDatabaseEnv,
  runOriginalMigration,
  validateMigrationAccessScope,
  validateMigrationDatabaseEnv,
} = (await import(
  new URL('../../apps/api/dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../../apps/api/src/original-migration/index.ts')
const { connectAccessStore } = (await import(
  new URL('../../apps/api/dist/access-store.js', import.meta.url).href
)) as typeof import('../../apps/api/src/access-store.ts')
const { connectAssetStore } = (await import(
  new URL('../../apps/api/dist/asset-store.js', import.meta.url).href
)) as typeof import('../../apps/api/src/asset-store.ts')
const { connectBookStore } = (await import(
  new URL('../../apps/api/dist/book-store.js', import.meta.url).href
)) as typeof import('../../apps/api/src/book-store.ts')
const { connectCanvasStore } = (await import(
  new URL('../../apps/api/dist/canvas-store.js', import.meta.url).href
)) as typeof import('../../apps/api/src/canvas-store.ts')
const { connectJmStore } = (await import(
  new URL('../../apps/api/dist/jm-store.js', import.meta.url).href
)) as typeof import('../../apps/api/src/jm-store.ts')
const { connectPopostStore } = (await import(
  new URL('../../apps/api/dist/popost/store.js', import.meta.url).href
)) as typeof import('../../apps/api/src/popost/store.ts')
const { connectPromptStore } = (await import(
  new URL('../../apps/api/dist/prompt-store.js', import.meta.url).href
)) as typeof import('../../apps/api/src/prompt-store.ts')
const { connectScriptVideoStore } = (await import(
  new URL('../../apps/api/dist/script-video/store.js', import.meta.url).href
)) as typeof import('../../apps/api/src/script-video/store.ts')
const { connectWorkflowStore } = (await import(
  new URL('../../apps/api/dist/workflow-store.js', import.meta.url).href
)) as typeof import('../../apps/api/src/workflow-store.ts')

type Parsed = {
  command: MigrationCommand | null
  sources: string[]
  cacheDir: string
  workspaceId: string
  ownerNamespace: string
  userId: string
  batchId?: string
  output?: string
  markdown?: string
  json: boolean
  help: boolean
}

const COMMANDS = new Set<MigrationCommand>(['plan', 'apply', 'verify', 'rollback', 'report'])
const MUTATING_COMMANDS = new Set<MigrationCommand>(['apply', 'verify', 'rollback'])

function usage(): string {
  return [
    'Usage:',
    '  node tools/original-data-migration/cli.mts <plan|apply|verify|rollback|report>',
    '    --source <path> [--source <path>...]',
    '    --workspace-id <id> --owner-namespace <namespace> --user-id <id>',
    '    [--cache-dir <private-dir>] [--batch-id <id>] [--output <json>] [--markdown <md>] [--json]',
    '',
    'plan and report never connect to business databases. apply, verify and rollback require',
    'isolated loopback PostgreSQL test databases named optisensus_test_* with the test-space marker.',
    'All OPTISENSUS_*_DATABASE_URL values must point to the same test database with runtime roles.',
    'Original source paths are read-only. Outputs, archives and object stores must not overlap sources.',
  ].join('\n')
}

function commandOf(raw: string | undefined): MigrationCommand | null {
  return raw !== undefined && COMMANDS.has(raw as MigrationCommand) ? (raw as MigrationCommand) : null
}

function applyValueFlag(parsed: Parsed, flag: string, value: string): void {
  if (flag === '--source') parsed.sources.push(value)
  else if (flag === '--cache-dir') parsed.cacheDir = value
  else if (flag === '--workspace-id') parsed.workspaceId = value
  else if (flag === '--owner-namespace') parsed.ownerNamespace = value
  else if (flag === '--user-id') parsed.userId = value
  else if (flag === '--batch-id') parsed.batchId = value
  else if (flag === '--output') parsed.output = value
  else if (flag === '--markdown') parsed.markdown = value
  else throw new Error('INVALID_ARGUMENT')
}

function isHelpFlag(flag: string | undefined): boolean {
  return flag === '--help' || flag === '-h'
}

function parseArgs(argv: readonly string[]): Parsed {
  const help = argv.some(isHelpFlag)
  const parsed: Parsed = {
    command: commandOf(argv[0]),
    sources: [],
    cacheDir: '.cache/original-data-migration-1229/run',
    workspaceId: '',
    ownerNamespace: '',
    userId: '',
    json: false,
    help,
  }
  for (let index = 1; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === undefined) continue
    if (isHelpFlag(flag)) continue
    if (flag === '--json') {
      parsed.json = true
      continue
    }
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) throw new Error('INVALID_ARGUMENT')
    applyValueFlag(parsed, flag, value)
    index += 1
  }
  if (!help && parsed.command === null) throw new Error('INVALID_COMMAND')
  return parsed
}

function envUrl(name: string): string | undefined {
  const value = process.env[name]
  return value !== undefined && value.length > 0 ? value : undefined
}

function requiredEnvUrl(name: string): string {
  const value = envUrl(name)
  if (value === undefined) throw new Error('MIGRATION_DATABASE_ENV_MISSING')
  return value
}

type DatabaseUrls = {
  identity: string
  project: string
  canvas: string
  assets: string
  books: string
  jm: string
  workflows: string
}

function databaseUrls(): DatabaseUrls {
  return {
    identity: requiredEnvUrl('OPTISENSUS_IDENTITY_DATABASE_URL'),
    project: requiredEnvUrl('OPTISENSUS_PROJECT_DATABASE_URL'),
    canvas: requiredEnvUrl('OPTISENSUS_CANVAS_DATABASE_URL'),
    assets: requiredEnvUrl('OPTISENSUS_ASSETS_DATABASE_URL'),
    books: requiredEnvUrl('OPTISENSUS_BOOKS_DATABASE_URL'),
    jm: requiredEnvUrl('OPTISENSUS_JM_DATABASE_URL'),
    workflows: requiredEnvUrl('OPTISENSUS_WORKFLOWS_DATABASE_URL'),
  }
}

type ClosableStore = { disconnect: () => Promise<unknown> }

async function disconnectStores(closers: readonly ClosableStore[]): Promise<void> {
  await Promise.allSettled(closers.map((store) => store.disconnect()))
}

async function connectMigrationStores(urls: DatabaseUrls) {
  const closers: ClosableStore[] = []
  try {
    const access = await connectAccessStore(urls.identity, urls.project)
    closers.push(access)
    const canvas = await connectCanvasStore(urls.canvas)
    closers.push(canvas)
    const asset = await connectAssetStore(urls.assets)
    closers.push(asset)
    const books = await connectBookStore(urls.books)
    closers.push(books)
    const jm = await connectJmStore(urls.jm, urls.assets)
    closers.push(jm)
    const workflows = await connectWorkflowStore(urls.workflows)
    closers.push(workflows)
    const prompts = await connectPromptStore(urls.canvas)
    closers.push(prompts)
    const scriptVideo = await connectScriptVideoStore(urls.project)
    closers.push(scriptVideo)
    const popost = await connectPopostStore(urls.project)
    closers.push(popost)
    return {
      access,
      closers,
      stores: { access, canvas, asset, books, jm, workflows, prompts, scriptVideo, popost },
    }
  } catch (error) {
    await disconnectStores(closers)
    throw error
  }
}

async function depsForMutation(
  scope: MigrationScope,
  platform: LocalObjectStorePlatformType,
): Promise<{
  deps: MigrationDeps
  scope: MigrationScope
  close: () => Promise<void>
}> {
  const spec = validateMigrationDatabaseEnv(process.env)
  await probeMigrationDatabaseEnv(spec)
  const connected = await connectMigrationStores(databaseUrls())
  try {
    const resolvedScope = await validateMigrationAccessScope({ access: connected.access, scope })
    return {
      deps: { platform, ...connected.stores },
      scope: resolvedScope,
      close: () => disconnectStores(connected.closers),
    }
  } catch (error) {
    await disconnectStores(connected.closers)
    throw error
  }
}

async function writeOptional(path: string | undefined, content: string): Promise<void> {
  if (path === undefined) return
  const absolute = resolve(path)
  await mkdir(dirname(absolute), { recursive: true, mode: 0o700 })
  const temporary = `${absolute}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, content, { mode: 0o600, flag: 'wx' })
    await rename(temporary, absolute)
  } finally {
    await rm(temporary, { force: true })
  }
}

type ConnectedMigration = {
  deps: MigrationDeps
  scope: MigrationScope
  close: () => Promise<void>
}

function requestedScope(args: Parsed): MigrationScope {
  return {
    workspaceId: args.workspaceId,
    ownerNamespace: args.ownerNamespace,
    userId: args.userId,
  }
}

async function connectionFor(
  args: Parsed,
  command: MigrationCommand,
  platform: LocalObjectStorePlatformType,
): Promise<ConnectedMigration> {
  const scope = requestedScope(args)
  if (MUTATING_COMMANDS.has(command)) return depsForMutation(scope, platform)
  return { deps: { platform }, scope, close: async () => undefined }
}

async function executeMigration(
  args: Parsed,
  command: MigrationCommand,
  paths: { ledgerFile: string; artifactsDir: string; objectStoreDir: string },
  platform: LocalObjectStorePlatformType,
): Promise<MigrationReport> {
  const connected = await connectionFor(args, command, platform)
  try {
    return await runOriginalMigration(
      command,
      {
        sources: args.sources,
        scope: connected.scope,
        paths,
        ...(args.batchId === undefined ? {} : { batchId: args.batchId }),
      },
      connected.deps,
    )
  } finally {
    await connected.close()
  }
}

async function emitReport(args: Parsed, report: MigrationReport): Promise<void> {
  await writeOptional(args.output, `${JSON.stringify(report, null, 2)}\n`)
  await writeOptional(args.markdown, markdownOf(report))
  if (args.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    return
  }
  process.stdout.write(
    `batch=${report.batchId} files=${report.summary.files} units=${report.summary.units} mapped=${report.summary.mapped} raw=${report.summary.rawPreserved} duplicates=${report.summary.duplicates} rejected=${report.summary.rejected} credentials_excluded=${report.summary.credentialsExcluded} missing_refs=${report.summary.missingReferences} batch_targets_created=${report.summary.targetsCreated} this_run_targets_created=${report.thisRun.targetsCreated} this_run_targets_reused=${report.thisRun.targetsReused} this_run_targets_candidate=${report.thisRun.targetsCandidate}\n`,
  )
}

function assertRequiredArgs(args: Parsed): void {
  if (
    args.sources.length === 0 ||
    args.workspaceId.length === 0 ||
    args.ownerNamespace.length === 0 ||
    args.userId.length === 0
  )
    throw new Error('MISSING_REQUIRED_ARGUMENT')
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    process.stdout.write(`${usage()}\n`)
    return
  }
  const command = args.command
  if (command === null) throw new Error('INVALID_COMMAND')
  assertRequiredArgs(args)
  const cacheDir = resolve(args.cacheDir)
  const paths = {
    ledgerFile: resolve(cacheDir, 'migration-ledger.sqlite'),
    artifactsDir: resolve(cacheDir, 'artifacts'),
    objectStoreDir: resolve(cacheDir, 'object-store'),
  }
  await assertMigrationPathsIsolated({
    sources: args.sources,
    cacheDir,
    ...paths,
    ...(args.output === undefined ? {} : { output: args.output }),
    ...(args.markdown === undefined ? {} : { markdown: args.markdown }),
  })
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  try {
    const report = await executeMigration(args, command, paths, platform)
    await emitReport(args, report)
  } finally {
    platform.close()
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    const code =
      error instanceof Error && /^[A-Z0-9_:-]+$/u.test(error.message)
        ? error.message
        : 'MIGRATION_COMMAND_FAILED'
    process.stderr.write(`${code}\n`)
    process.exitCode = 1
  })
}
