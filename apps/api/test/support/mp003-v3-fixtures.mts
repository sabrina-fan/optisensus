import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PlatformMediaClient, type MediaCaller } from '../../src/mp-003-client.ts'
import type {
  AudioExtractJobRequestV3,
  ConcatJobRequestV3,
  CropJobRequestV3,
  ExecutionV3,
  FrameRequestV2,
  JobRequestV3,
  LookupRequestV3,
  ProbeRequestV3,
  ProbeResultV3,
  RenewRequestV3,
  TranscodeJobRequestV3,
} from '../../src/mp-003-contract.ts'
import { simulatorToken, type Mp003Simulator } from './mp-003-simulator.mts'
import type { SimulatedExecution } from './mp-003-simulator-types.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))

export function readText(relative: string): string {
  return readFileSync(resolve(root, relative), 'utf8')
}

export function readJson(relative: string): unknown {
  return JSON.parse(readText(relative)) as unknown
}

export function sha256(relative: string): string {
  return createHash('sha256')
    .update(readFileSync(resolve(root, relative)))
    .digest('hex')
}

type V3Doc = {
  info: { version: string }
  paths: Record<
    string,
    {
      post?: {
        requestBody?: {
          content: Record<string, { examples: Record<string, { value: unknown }> }>
        }
      }
    }
  >
}

type V2Doc = {
  paths: Record<
    string,
    {
      post?: {
        requestBody?: {
          content: Record<string, { examples: Record<string, { value: unknown }> }>
        }
      }
    }
  >
}

export const v3Doc = readJson('contracts/mp-003-v3/openapi.json') as V3Doc
const v3Jobs = v3Doc.paths['/v3/media/jobs']!.post!.requestBody!.content['application/json']!.examples
export const audioM4a = v3Jobs.audioM4a!.value as AudioExtractJobRequestV3
export const cropJob = v3Jobs.crop!.value as CropJobRequestV3
export const transcodeJob = v3Jobs.transcode!.value as TranscodeJobRequestV3
export const concatCopy = v3Jobs.concatCopy!.value as ConcatJobRequestV3
export const concatTranscode = v3Jobs.concatTranscode!.value as ConcatJobRequestV3
export const probeExample = v3Doc.paths['/v3/media/probe']!.post!.requestBody!.content['application/json']!
  .examples.probe!.value as ProbeRequestV3
export const renewExample = v3Doc.paths['/v3/executions/{id}/renew']!.post!.requestBody!.content[
  'application/json'
]!.examples.renew!.value as RenewRequestV3
export const lookupExample = v3Doc.paths['/v3/executions/lookup']!.post!.requestBody!.content[
  'application/json'
]!.examples.lookup!.value as LookupRequestV3

const v2Doc = readJson('contracts/mp-003-v2/openapi.json') as V2Doc
const v2Samples =
  v2Doc.paths['/v2/media/frame-jobs']!.post!.requestBody!.content['application/json']!.examples
export const v2Timestamp = v2Samples.timestamp!.value as FrameRequestV2
export const v2TailPng = v2Samples.tailPngJm!.value as FrameRequestV2

type Mutable<T> = T extends readonly [unknown, ...unknown[]]
  ? { -readonly [K in keyof T]: Mutable<T[K]> }
  : T extends readonly (infer U)[]
    ? Mutable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Mutable<T[K]> }
      : T

export function mutable<T>(value: T): Mutable<T> {
  return structuredClone(value) as Mutable<T>
}

export function clientFor(
  simulator: Mp003Simulator,
  namespace: string,
  requestTimeout = 1000,
): PlatformMediaClient {
  return new PlatformMediaClient({
    baseUrl: simulator.url,
    timeoutMs: requestTimeout,
    authorization: () =>
      simulatorToken({
        clientId: 'example-app',
        environment: 'test',
        tenantId: 'tenant-1',
        ownerNamespace: namespace,
        actorId: 'user-1',
        scope: 'media.execute media.worker',
      }),
  })
}

export function callerOf(namespace: string, traceId = `trace-${namespace}`): MediaCaller {
  return { ownerNamespace: namespace, actorId: 'user-1', traceId }
}

function executionCallerOf(request: JobRequestV3): MediaCaller {
  return callerOf(request.context.namespace)
}

export async function acceptedFrame(client: PlatformMediaClient, request: FrameRequestV2): Promise<string> {
  const outcome = await client.submit(request)
  assert.equal(outcome.kind, 'accepted', JSON.stringify(outcome))
  return outcome.kind === 'accepted' ? outcome.executionId : ''
}

export async function acceptedJob(client: PlatformMediaClient, request: JobRequestV3): Promise<string> {
  const outcome = await client.submitJob(request)
  assert.equal(outcome.kind, 'accepted', JSON.stringify(outcome))
  return outcome.kind === 'accepted' ? outcome.executionId : ''
}

export async function completedJob(
  simulator: Mp003Simulator,
  client: PlatformMediaClient,
  request: JobRequestV3,
): Promise<ExecutionV3> {
  const id = await acceptedJob(client, request)
  simulator.complete(id)
  const state = await client.getExecutionV3(id, executionCallerOf(request), request.context.tenantId)
  assert.equal(state.kind, 'found')
  if (state.kind !== 'found') throw new Error('模拟执行未找到')
  return state.execution
}

export async function probeValue(client: PlatformMediaClient, namespace: string): Promise<ProbeResultV3> {
  const request = mutable(probeExample)
  request.context.namespace = namespace
  request.context.traceId = `trace-${namespace}-probe`
  const probe = await client.probeMediaV3(request)
  assert.equal(probe.kind, 'found')
  if (probe.kind !== 'found') throw new Error('探测结果未找到')
  return probe.value
}

export function requireOutput(execution: ExecutionV3): NonNullable<ExecutionV3['output']> {
  const output = execution.output
  if (output === undefined) throw new Error('执行输出缺失')
  return output
}

export function storedExecution(simulator: Mp003Simulator, executionId: string): SimulatedExecution {
  const execution = simulator.executionOf(executionId)
  if (execution === undefined) throw new Error(`执行不存在: ${executionId}`)
  return execution
}
