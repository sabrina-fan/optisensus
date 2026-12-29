#!/usr/bin/env node
import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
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

function parseArgs(argv: readonly string[]): Parsed {
  const help = argv.includes('--help') || argv.includes('-h')
  const rawCommand = argv[0]
  const command =
    rawCommand !== undefined && COMMANDS.has(rawCommand as MigrationCommand)
      ? (rawCommand as MigrationCommand)
      : null
  const parsed: Parsed = {
    command,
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
    const value = argv[index + 1]
    if (flag === '--help' || flag === '-h') continue
    if (flag === '--json') {
      parsed.json = true
      continue
    }
    if (flag === undefined) continue
    if (value === undefined || value.startsWith('--')) throw new Error('INVALID_ARGUMENT')
    if (flag === '--source') parsed.sources.push(value)
    else if (flag === '--cache-dir') parsed.cacheDir = value
    else if (flag === '--workspace-id') parsed.workspaceId = value
    else if (flag === '--owner-namespace') parsed.ownerNamespace = value
    else if (flag === '--user-id') parsed.userId = value
    else if (flag === '--batch-id') parsed.batchId = value
    else if (flag === '--output') parsed.output = value
    else if (flag === '--markdown') parsed.markdown = value
    else throw new Error('INVALID_ARGUMENT')
    index += 1
  }
  if (!help && command === null) throw new Error('INVALID_COMMAND')
  return parsed
}

function envUrl(name: string): string | undefined {
  const value = process.env[name]
  return value !== undefined && value.length > 0 ? value : undefined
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
  const identityUrl = envUrl('OPTISENSUS_IDENTITY_DATABASE_URL')
  const projectUrl = envUrl('OPTISENSUS_PROJECT_DATABASE_URL')
  const canvasUrl = envUrl('OPTISENSUS_CANVAS_DATABASE_URL')
  const assetsUrl = envUrl('OPTISENSUS_ASSETS_DATABASE_URL')
  const booksUrl = envUrl('OPTISENSUS_BOOKS_DATABASE_URL')
  const jmUrl = envUrl('OPTISENSUS_JM_DATABASE_URL')
  const workflowsUrl = envUrl('OPTISENSUS_WORKFLOWS_DATABASE_URL')
  if (
    identityUrl === undefined ||
    projectUrl === undefined ||
    canvasUrl === undefined ||
    assetsUrl === undefined ||
    booksUrl === undefined ||
    jmUrl === undefined ||
    workflowsUrl === undefined
  )
    throw new Error('MIGRATION_DATABASE_ENV_MISSING')
  const closers: { disconnect: () => Promise<unknown> }[] = []
  try {
    const access = await connectAccessStore(identityUrl, projectUrl)
    closers.push(access)
    const canvas = await connectCanvasStore(canvasUrl)
    closers.push(canvas)
    const asset = await connectAssetStore(assetsUrl)
    closers.push(asset)
    const books = await connectBookStore(booksUrl)
    closers.push(books)
    const jm = await connectJmStore(jmUrl, assetsUrl)
    closers.push(jm)
    const workflows = await connectWorkflowStore(workflowsUrl)
    closers.push(workflows)
    const prompts = await connectPromptStore(canvasUrl)
    closers.push(prompts)
    const scriptVideo = await connectScriptVideoStore(projectUrl)
    closers.push(scriptVideo)
    const popost = await connectPopostStore(projectUrl)
    closers.push(popost)
    const resolvedScope = await validateMigrationAccessScope({ access, scope })
    return {
      deps: { platform, access, canvas, asset, books, jm, workflows, prompts, scriptVideo, popost },
      scope: resolvedScope,
      close: async () => {
        await Promise.allSettled(closers.map((store) => store.disconnect()))
        platform.close()
      },
    }
  } catch (error) {
    await Promise.allSettled(closers.map((store) => store.disconnect()))
    throw error
  }
}

function markdownOf(report: MigrationReport): string {
  const summary = report.summary
  const run = report.thisRun
  const lines = [
    `# Original data migration ${report.command}`,
    '',
    `- Batch: \`${report.batchId}\``,
    `- Source digest: \`${report.sourceDigest}\``,
    '',
    '## Batch cumulative',
    '',
    `- Files: ${summary.files}`,
    `- Units: ${summary.units}`,
    `- Mapped files: ${summary.mapped}`,
    `- Raw preserved: ${summary.rawPreserved}`,
    `- Duplicates: ${summary.duplicates}`,
    `- Rejected: ${summary.rejected}`,
    `- Credentials excluded: ${summary.credentialsExcluded}`,
    `- Missing references: ${summary.missingReferences}`,
    `- Historical targets created: ${summary.targetsCreated}`,
    `- Historical targets retained: ${summary.targetsRetained}`,
    '',
    '## This run',
    '',
    `- Files processed: ${run.files}`,
    `- Mapped files: ${run.mapped}`,
    `- Raw preserved: ${run.rawPreserved}`,
    `- Duplicates: ${run.duplicates}`,
    `- Rejected: ${run.rejected}`,
    `- Credentials excluded: ${run.credentialsExcluded}`,
    `- Targets created in this run: ${run.targetsCreated}`,
    `- Targets reused in this run: ${run.targetsReused}`,
    `- Candidate targets observed: ${run.targetsCandidate}`,
    '',
    '## Failures',
    '',
    ...(report.failures.length === 0
      ? ['None.']
      : report.failures.map((failure) => `- \`${failure.sourceKey}\`: ${failure.code}`)),
    '',
    '## Retained originals',
    '',
    ...(report.retainedOriginals.length === 0
      ? ['None.']
      : report.retainedOriginals.map(
          (item) =>
            `- \`${item.sourceKey}\` (${item.kind}, \`${item.digest.slice(0, 16)}\`): ${item.reasonCodes.join(', ')}`,
        )),
    '',
    '## Checks',
    '',
    ...report.checks.map(
      (check) =>
        `- ${check.status}: \`${check.id}\` (${check.actual ?? 'n/a'}/${check.expected ?? 'n/a'}) ${check.detail}`,
    ),
    ...(report.rollback === undefined
      ? []
      : [
          '',
          '## Rollback',
          '',
          `- Removed targets: ${report.rollback.removed}`,
          `- Retained targets: ${report.rollback.retained}`,
          `- Released object holds: ${report.rollback.releasedObjects}`,
          `- Retained object holds: ${report.rollback.retainedHolds}`,
          ...report.rollback.targets
            .filter((item) => item.status === 'retained')
            .map((item) => `- Retained \`${item.kind}\`: \`${item.id}\` (${item.reasonCodes.join(', ')})`),
        ]),
    '',
    'Reports contain hashes, counts, and field names only. Raw source content is stored only in the private content-addressed artifact directory.',
    '',
  ]
  return lines.join('\n')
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

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    process.stdout.write(`${usage()}\n`)
    return
  }
  const command = args.command
  if (command === null) throw new Error('INVALID_COMMAND')
  if (
    args.sources.length === 0 ||
    args.workspaceId.length === 0 ||
    args.ownerNamespace.length === 0 ||
    args.userId.length === 0
  )
    throw new Error('MISSING_REQUIRED_ARGUMENT')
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
  let connected: { deps: MigrationDeps; scope: MigrationScope; close: () => Promise<void> } | undefined
  try {
    const requestedScope: MigrationScope = {
      workspaceId: args.workspaceId,
      ownerNamespace: args.ownerNamespace,
      userId: args.userId,
    }
    connected = MUTATING_COMMANDS.has(command)
      ? await depsForMutation(requestedScope, platform)
      : {
          deps: { platform },
          scope: requestedScope,
          close: async () => platform.close(),
        }
    const report = await runOriginalMigration(
      command,
      {
        sources: args.sources,
        scope: connected.scope,
        paths,
        ...(args.batchId === undefined ? {} : { batchId: args.batchId }),
      },
      connected.deps,
    )
    await writeOptional(args.output, `${JSON.stringify(report, null, 2)}\n`)
    await writeOptional(args.markdown, markdownOf(report))
    if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    else {
      process.stdout.write(
        `batch=${report.batchId} files=${report.summary.files} units=${report.summary.units} mapped=${report.summary.mapped} raw=${report.summary.rawPreserved} duplicates=${report.summary.duplicates} rejected=${report.summary.rejected} credentials_excluded=${report.summary.credentialsExcluded} missing_refs=${report.summary.missingReferences} batch_targets_created=${report.summary.targetsCreated} this_run_targets_created=${report.thisRun.targetsCreated} this_run_targets_reused=${report.thisRun.targetsReused} this_run_targets_candidate=${report.thisRun.targetsCandidate}\n`,
      )
    }
  } finally {
    if (connected !== undefined) await connected.close()
    else platform.close()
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
