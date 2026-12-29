import type {
  MigrationCommand,
  MigrationProjectMapping,
  MigrationProjectWorkbench,
  MigrationScope,
} from '../../apps/api/src/original-migration/index.ts'

const commands = new Set<MigrationCommand>(['plan', 'apply', 'verify', 'rollback', 'report'])
const projectKinds = {
  'jm-task': 'jm',
  'script-video': 'ic',
  'cy-job': 'cy',
  'cy-studio-project': 'cy',
  'popost-zip': 'ic',
  'popost-media': 'ic',
  'remake-zip': 'ic',
  'remake-media': 'ic',
} as const
const singleton = {
  '--cache-dir': 'cacheDir',
  '--workspace-id': 'workspaceId',
  '--owner-namespace': 'ownerNamespace',
  '--user-id': 'userId',
  '--batch-id': 'batchId',
  '--output': 'output',
  '--markdown': 'markdown',
  '--ic-owner-map': 'icOwnerMap',
} as const

export type Parsed = {
  command: MigrationCommand | null
  sources: string[]
  cacheDir: string
  workspaceId: string
  ownerNamespace: string
  userId: string
  ownerNamespaces: Partial<Record<MigrationProjectWorkbench, string>>
  projectMappings: MigrationProjectMapping[]
  icOwnerMap?: string
  batchId?: string
  output?: string
  markdown?: string
  json: boolean
  help: boolean
}

function invalid(): never {
  throw new Error('INVALID_ARGUMENT')
}

function projectTarget(raw: string): MigrationProjectMapping {
  const match = /^([a-z-]+):(unit_[0-9a-f]{24}):([0-9a-f]{64})=([A-Za-z0-9._:-]{1,128})$/u.exec(raw)
  if (!match || !Object.hasOwn(projectKinds, match[1]!)) invalid()
  const sourceKind = match[1] as keyof typeof projectKinds
  return {
    sourceKind,
    workbench: projectKinds[sourceKind],
    sourceProjectId: match[2]!,
    sourceDigest: match[3]!,
    projectId: match[4]!,
  }
}

function addNamespace(namespaces: Parsed['ownerNamespaces'], raw: string) {
  const match = /^(ic|cy|jm)=([A-Za-z0-9._:-]{1,128})$/u.exec(raw)
  if (!match || Object.hasOwn(namespaces, match[1]!)) invalid()
  namespaces[match[1] as MigrationProjectWorkbench] = match[2]!
}

function appendOption(parsed: Parsed, flag: string, value: string, seen: Set<string>) {
  if (flag === '--source') parsed.sources.push(value)
  else if (flag === '--workbench-namespace') addNamespace(parsed.ownerNamespaces, value)
  else if (flag === '--project-target') parsed.projectMappings.push(projectTarget(value))
  else {
    if (!Object.hasOwn(singleton, flag) || seen.has(flag)) invalid()
    seen.add(flag)
    parsed[singleton[flag as keyof typeof singleton]] = value
  }
}

function isHelpFlag(flag: string) {
  return flag === '--help' || flag === '-h'
}

export function parseArgs(argv: readonly string[]): Parsed {
  const command = argv[0] as MigrationCommand
  const parsed: Parsed = {
    command: commands.has(command) ? command : null,
    sources: [],
    cacheDir: '.cache/original-data-migration-1229/run',
    workspaceId: '',
    ownerNamespace: '',
    userId: '',
    ownerNamespaces: {},
    projectMappings: [],
    json: false,
    help: argv.some(isHelpFlag),
  }
  const seen = new Set<string>()
  for (let index = 1; index < argv.length; index += 1) {
    const flag = argv[index]!
    if (isHelpFlag(flag)) continue
    if (flag === '--json') {
      parsed.json = true
      continue
    }
    const value = argv[++index]
    if (!value?.trim() || value.startsWith('--')) invalid()
    appendOption(parsed, flag, value, seen)
  }
  if (!parsed.help && !parsed.command) throw new Error('INVALID_COMMAND')
  return parsed
}

export function requestedScope(args: Parsed): MigrationScope {
  return {
    workspaceId: args.workspaceId,
    ownerNamespace: args.ownerNamespace,
    userId: args.userId,
    ownerNamespaces: args.ownerNamespaces,
  }
}
