import { IntegrationError } from '../integration/safety.mts'
import type { RecoveryEnvironment } from './context.mts'
import {
  acquireHold,
  completeWriteGrant,
  createCompletedWriteVersion,
  createWriteGrant,
  decodeCompleteWrite,
  errorCodeOf,
  getStorageVersion,
  platformRequest,
  putWriteGrant,
  readStorageVersionBytes,
  releaseHold,
  runStorageCleanup,
  sha256Hex,
  type StorageTokenInput,
  type WriteGrantResult,
} from './platform.mts'
import { type KeyChoice, type ProviderCaller, storageTokenInput } from './provider-auth.mts'

export type ProviderOutputMode = 'write-grant' | 'completed-version' | 'write-grant-unuploaded'

export type PreparedProviderOutput = {
  readonly mode: ProviderOutputMode
  readonly objectVersion: string
  readonly versionId: string | null
  readonly writeId: string | null
  readonly writeCompleted: boolean
  readonly sha256: string
  readonly byteSize: number
}

type OutputPreparation = {
  readonly tokenInput: StorageTokenInput
  readonly grant: WriteGrantResult
  readonly sha256: string
}

async function beginOutput(input: {
  readonly env: RecoveryEnvironment
  readonly caller: ProviderCaller
  readonly bytes: Buffer
  readonly key?: KeyChoice
}): Promise<OutputPreparation> {
  const tokenInput = storageTokenInput(
    input.env,
    input.caller,
    input.key === undefined ? {} : { key: input.key },
  )
  const grant = await createWriteGrantForOutput(tokenInput)
  return { tokenInput, grant, sha256: sha256Hex(input.bytes) }
}

function createWriteGrantForOutput(tokenInput: StorageTokenInput): Promise<WriteGrantResult> {
  return createWriteGrant(tokenInput, {
    contentType: 'image/jpeg',
    maxBytes: 8 * 1024 * 1024,
    retentionClass: 'result',
  })
}

function pendingOutput(
  mode: ProviderOutputMode,
  grant: WriteGrantResult,
  sha256: string,
  bytes: Buffer,
): PreparedProviderOutput {
  return {
    mode,
    objectVersion: grant.writeId,
    versionId: null,
    writeId: grant.writeId,
    writeCompleted: false,
    sha256,
    byteSize: bytes.length,
  }
}

async function uploadOutput(grant: WriteGrantResult, bytes: Buffer): Promise<void> {
  const uploaded = await putWriteGrant(grant.grantUrl, bytes, 'image/jpeg')
  if (uploaded.status !== 200) {
    throw new IntegrationError(
      'PROVIDER_OUTPUT_UPLOAD_FAILED',
      `模拟供应商上传输出失败（${uploaded.status} ${errorCodeOf(uploaded) ?? 'UNKNOWN'}）`,
    )
  }
}

async function finishOutput(
  preparation: OutputPreparation,
  bytes: Buffer,
  fileName: string,
): Promise<PreparedProviderOutput> {
  const completed = await completeWriteGrant(preparation.tokenInput, preparation.grant.writeId, {
    sha256: preparation.sha256,
    fileName,
  })
  if (completed.status !== 201 && completed.status !== 200) {
    throw new IntegrationError(
      'PROVIDER_OUTPUT_COMPLETE_FAILED',
      `模拟供应商完成输出写入失败（${completed.status} ${errorCodeOf(completed) ?? 'UNKNOWN'}）`,
    )
  }
  const versionId = decodeCompleteWrite(completed)
  if (versionId === undefined) {
    throw new IntegrationError('PROVIDER_OUTPUT_COMPLETE_FAILED', '完成写入响应缺少版本标识')
  }
  return {
    mode: 'completed-version',
    objectVersion: versionId,
    versionId,
    writeId: preparation.grant.writeId,
    writeCompleted: true,
    sha256: preparation.sha256,
    byteSize: bytes.length,
  }
}

export async function prepareProviderOutput(input: {
  readonly env: RecoveryEnvironment
  readonly caller: ProviderCaller
  readonly bytes: Buffer
  readonly mode: ProviderOutputMode
  readonly fileName: string
  readonly key?: KeyChoice
}): Promise<PreparedProviderOutput> {
  const preparation = await beginOutput(input)
  if (input.mode === 'write-grant-unuploaded') {
    return pendingOutput(input.mode, preparation.grant, preparation.sha256, input.bytes)
  }
  await uploadOutput(preparation.grant, input.bytes)
  if (input.mode === 'write-grant') {
    return pendingOutput(input.mode, preparation.grant, preparation.sha256, input.bytes)
  }
  return finishOutput(preparation, input.bytes, input.fileName)
}

export async function providerReadVersionBytes(
  env: RecoveryEnvironment,
  caller: ProviderCaller,
  versionId: string,
): Promise<{ status: number; bytes: Buffer; sha256: string }> {
  const tokenInput = storageTokenInput(env, caller)
  const read = await readStorageVersionBytes(tokenInput, versionId)
  return { status: read.status, bytes: read.bytes, sha256: sha256Hex(read.bytes) }
}

export async function providerVersion(
  env: RecoveryEnvironment,
  caller: ProviderCaller,
  versionId: string,
): Promise<{ status: number; version?: Record<string, unknown> }> {
  const tokenInput = storageTokenInput(env, caller)
  const result = await getStorageVersion(tokenInput, versionId)
  return {
    status: result.status,
    ...(result.version === undefined ? {} : { version: { ...result.version } }),
  }
}

export {
  acquireHold,
  completeWriteGrant,
  createCompletedWriteVersion,
  createWriteGrant,
  errorCodeOf,
  platformRequest,
  putWriteGrant,
  releaseHold,
  runStorageCleanup,
  sha256Hex,
}
