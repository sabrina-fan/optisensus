import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

export type ContractName =
  | 'mp-002'
  | 'mp-003'
  | 'mp-003-v2'
  | 'mp-003-v3.1'
  | 'mp-003-v3.2'
  | 'mp-003-v3'
  | 'mp-005'
  | 'mp-005-v0.9'
  | 'mp-006'
  | 'mp-cny'
  | 'mp-cost'

export const contractNames: readonly ContractName[] = [
  'mp-002',
  'mp-003',
  'mp-003-v2',
  'mp-003-v3',
  'mp-003-v3.1',
  'mp-003-v3.2',
  'mp-005',
  'mp-005-v0.9',
  'mp-006',
  'mp-cny',
  'mp-cost',
]

const mediaV31Schemas = [
  'AudioExtractJob',
  'ConcatJob',
  'CropJob',
  'FrameSampleJob',
  'Lookup',
  'ProbeRequest',
  'RenewRequest',
  'TranscodeJob',
] as const

const modelSchemas = {
  requestVersionSchemas: ['InvocationRequest'],
  responseVersionSchemas: [
    'CapabilityListResponse',
    'ProfileResponse',
    'ProfileListResponse',
    'VersionListResponse',
    'PublishResponse',
    'CredentialResponse',
    'CredentialListResponse',
    'InvocationResponse',
    'InvocationSubmitResponse',
    'StreamChunkEvent',
    'StreamCompletedEvent',
    'StreamErrorEvent',
  ],
} as const

const layouts: Record<
  ContractName,
  {
    readonly localDirectory: string
    readonly requestVersionSchemas: readonly string[]
    readonly previousVersions?: readonly string[]
    readonly responseVersionSchemas?: readonly string[]
  }
> = {
  'mp-002': {
    localDirectory: 'apps/api/contracts/mp-002',
    requestVersionSchemas: [],
  },
  'mp-003': {
    localDirectory: 'contracts/mp-003',
    requestVersionSchemas: ['FrameRequest', 'Lookup'],
  },
  'mp-003-v2': {
    localDirectory: 'contracts/mp-003-v2',
    requestVersionSchemas: ['FrameRequest', 'Lookup', 'ProbeRequest', 'RenewRequest'],
  },
  'mp-003-v3': {
    localDirectory: 'contracts/mp-003-v3',
    requestVersionSchemas: [
      'AudioExtractJob',
      'CropJob',
      'TranscodeJob',
      'ConcatJob',
      'Lookup',
      'ProbeRequest',
      'RenewRequest',
    ],
  },
  'mp-003-v3.1': {
    localDirectory: 'contracts/mp-003-v3.1',
    requestVersionSchemas: mediaV31Schemas,
  },
  'mp-003-v3.2': {
    localDirectory: 'contracts/mp-003-v3.2',
    requestVersionSchemas: [...mediaV31Schemas, 'TrimJob'],
  },
  'mp-005': {
    localDirectory: 'contracts/mp-005',
    previousVersions: ['0.7.0', '0.6.0'],
    ...modelSchemas,
  },
  'mp-005-v0.9': {
    localDirectory: 'contracts/mp-005-v0.9',
    previousVersions: ['0.8.0', '0.7.0', '0.6.0'],
    ...modelSchemas,
  },
  'mp-cost': { localDirectory: 'contracts/mp-cost', requestVersionSchemas: [] },
  'mp-cny': {
    localDirectory: 'contracts/mp-cny',
    requestVersionSchemas: [],
  },
  'mp-006': {
    localDirectory: 'contracts/mp-006',
    previousVersions: ['0.5.0', '0.4.0'],
    responseVersionSchemas: [
      'SpeechTranscriptionResponse',
      'SpeechAnalysisResponse',
      'SpeechSynthesisResponse',
      'SpeechRealtimeTranscriptionResponse',
    ],
    requestVersionSchemas: [
      'SpeechSubmitRequest',
      'SpeechLookupRequest',
      'SpeechAnalysisRequest',
      'SpeechAnalysisLookupRequest',
      'SpeechSynthesisSubmitRequest',
      'SpeechRealtimeSubmitRequest',
    ],
  },
}

type JsonObject = Record<string, unknown>
function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function contractObject(value: unknown, label: string): JsonObject {
  assert(isObject(value), label)
  return value
}

export function readContract(text: string) {
  const doc = contractObject(JSON.parse(text), '契约根节点须为对象')
  const info = contractObject(doc.info, '契约缺少 info')
  assert.equal(typeof info.version, 'string', '契约缺少版本')
  const components = contractObject(doc.components, '契约缺少 components')
  const schemas = contractObject(components.schemas, '契约缺少 schemas')
  return { doc, info, schemas }
}

function readPin(file: string) {
  const pin = contractObject(JSON.parse(readFileSync(file, 'utf8')), '契约锁须为对象')
  const { version, sha256 } = pin
  assert(typeof version === 'string' && /^\d+\.\d+\.\d+$/u.test(version), '契约锁缺少版本')
  assert(typeof sha256 === 'string' && /^[a-f0-9]{64}$/u.test(sha256), '契约锁摘要无效')
  return { version, sha256 }
}

export function localContractRoot(name: ContractName): string {
  const { localDirectory } = layouts[name]
  const cwdRoot = process.cwd()
  return existsSync(resolve(cwdRoot, localDirectory, 'openapi.json')) ? cwdRoot : repoRoot
}

export function contractFiles(directory: string, name: ContractName) {
  assert(directory.trim(), '中台目录不能为空')
  const layout = layouts[name]
  const root = localContractRoot(name)
  const path = resolve(root, layout.localDirectory, 'openapi.json')
  const provider = resolve(directory, 'contracts/' + name + '/openapi.json')
  // stat 跟随链接，同时防止通过不同名称的硬链接自比对。
  const local = statSync(path, { bigint: true })
  const remote = statSync(provider, { bigint: true })
  assert(local.dev !== remote.dev || local.ino !== remote.ino, '中台契约不能与消费端为同一文件')
  const pin = readPin(resolve(root, layout.localDirectory, 'pin.json'))
  return {
    path,
    provider,
    pin,
    requestVersionSchemas: layout.requestVersionSchemas,
    previousVersions: layout.previousVersions ?? [],
    responseVersionSchemas: layout.responseVersionSchemas ?? [],
  }
}
