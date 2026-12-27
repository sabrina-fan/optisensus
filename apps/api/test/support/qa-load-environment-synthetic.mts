import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { PrepareBatchInput } from '../../../../tools/dev/integration/prepare-ops.mts'

export const state = {
  fault: '',
  closeFault: '',
  containers: new Map<string, string>(),
  open: new Set<string>(),
  removed: [] as string[],
  ca: ['original'],
}
export const postgres = 'a'.repeat(64)
export const redis = 'b'.repeat(64)
export const foreign = 'c'.repeat(64)
function check(stage: string) {
  if (state.fault === stage) throw new Error(stage)
}
function listContainers(args: string[]) {
  const owner = args
    .find((arg) => arg.startsWith('label=io.optisensus.'))
    ?.split('=')
    .at(-1)
  return [...state.containers]
    .filter(([, label]) => !owner || label.includes(owner))
    .map(([id]) => id)
    .join('\n')
}

function docker(args: string[], input: string) {
  if (args[0] !== '--context' || args[1] !== 'colima-optisensus') throw new Error('unexpected context')
  if (args.includes('up')) {
    state.containers.set(postgres, input)
    check('partial')
    state.containers.set(redis, input)
  } else if (args.includes('port')) return args.includes('postgres') ? '127.0.0.1:15432' : '127.0.0.1:16379'
  else if (args.includes('ps')) {
    return listContainers(args)
  } else if (args.includes('rm')) {
    for (const id of args.filter((x) => /^[a-f0-9]{64}$/.test(x))) {
      state.removed.push(id)
      if (state.fault !== 'residual') state.containers.delete(id)
    }
  } else throw new Error('unexpected command')
  return ''
}

export function spawn(name: string, args: string[]) {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    stdin: new PassThrough(),
  })
  setImmediate(() => {
    try {
      if (name !== 'docker') throw new Error('unexpected executable')
      child.stdout.end(docker(args, String(child.stdin.read() ?? '')))
      child.emit('close', 0)
    } catch (error) {
      child.emit('error', error)
    }
  })
  return child
}

export async function prepareBatch(input: PrepareBatchInput) {
  const { startComposeProject } = await import('../../../../tools/dev/integration/compose.mts')
  await startComposeProject(
    input.runId,
    { postgresPassword: 'fake', redisPassword: 'fake' },
    input.onComposeStarted,
  )
  check('prepare')
}

export function loadBatch() {
  check('load')
  return {
    state: {
      ports: {},
      scopes: ['ic', 'cy'].map((identityKey) => ({ identityKey, workbench: identityKey })),
    },
    manifest: { storageRoot: 'storage', tmpDir: 'tmp', identity: { primary: {} } },
    secrets: { identityPasswords: {} },
    runtimeSecrets: {},
  }
}

function open(name: string) {
  check(name)
  state.open.add(name)
  return {
    url: 'local',
    caPath: import.meta.filename,
    close: async () => {
      if (name === state.closeFault) throw new Error('close ' + name)
      state.open.delete(name)
    },
  }
}
export const createPublicKey = () => null
export const workerWorkDir = (workspace: string) => workspace
export const startMp005Simulator = () => open('simulator')
export const startProviderProxy = () => open('provider')
export const startQaLoadGateway = () => open('gateway')
export const getCACertificates = () => state.ca
export const setDefaultCACertificates = (ca: string[]) => {
  state.ca = ca
}
export const buildBusinessApiEnv = () => ({})
export const buildPlatformApiEnv = () => ({})
export const buildWorkerEnv = () => ({})
export const chromiumPathForTests = () => 'local'
export const reaperFor = () => ({})
export const freePort = () => 0
export const RuntimeDb = { connect: () => open('db') }
export const seedLProfiles = () => undefined
export const seedBookTranscription = () => undefined
export const createApiClient = () => ({ request: () => ({ status: 200 }), sessionFrom: () => ({}) })
export const configureLoadModels = () => check('configure')
export function startManagedService({ name }: { name: string }) {
  if (name === 'platform-api') check('storage_config_invalid')
  const service = open(name)
  return {
    stop: async () => {
      await service.close()
      return { stopped: true }
    },
  }
}
