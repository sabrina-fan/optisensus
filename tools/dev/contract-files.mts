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
  | 'mp-003-v3'
  | 'mp-005'
  | 'mp-006'

export const contractNames: readonly ContractName[] = [
  'mp-002',
  'mp-003',
  'mp-003-v2',
  'mp-003-v3',
  'mp-003-v3.1',
  'mp-005',
  'mp-006',
]

const layouts: Record<
  ContractName,
  {
    readonly localDirectory: string
    readonly requestVersionSchemas: readonly string[]
    readonly previousVersion?: string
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
    requestVersionSchemas: [
      'AudioExtractJob',
      'ConcatJob',
      'CropJob',
      'FrameSampleJob',
      'Lookup',
      'ProbeRequest',
      'RenewRequest',
      'TranscodeJob',
    ],
  },
  'mp-005': {
    localDirectory: 'contracts/mp-005',
    previousVersion: '0.6.0',
    requestVersionSchemas: ['InvocationRequest'],
  },
  'mp-006': {
    localDirectory: 'contracts/mp-006',
    previousVersion: '0.4.0',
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
  const pin = JSON.parse(readFileSync(resolve(root, layout.localDirectory, 'pin.json'), 'utf8'))
  return {
    path,
    provider,
    pin,
    requestVersionSchemas: layout.requestVersionSchemas,
    previousVersion: layout.previousVersion,
  }
}
