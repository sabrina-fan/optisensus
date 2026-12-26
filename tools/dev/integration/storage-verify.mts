import { createHash } from 'node:crypto'
import { FULL_SERVICE_SCOPE, secondNamespaceOf, signActorToken } from './identity-token.mts'
import { bearer, errorCodeOf, requestJson, requestRaw, type HttpResponse } from './platform-http.mts'
import type { RuntimeManifest, RuntimeSecrets } from './runtime-files.mts'
import { IntegrationError, isRecord } from './safety.mts'

const PRIMARY_ACTOR = 'synthetic-storage-primary'
const SECOND_ACTOR = 'synthetic-storage-second'
const PART_SIZE = 8
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PNG_CONTENT_TYPE = 'image/png'

export type StorageVerifyInput = {
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
  platformBaseUrl: string
  runId: string
}

export function syntheticPng(marker: string): Buffer {
  const tail = Buffer.from(marker, 'utf8')
  if (tail.length !== 16) throw new Error('合成 PNG 标记须为 16 字节')
  return Buffer.concat([PNG_MAGIC, tail])
}

export function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

function expectStatus(label: string, status: number, expected: number, json?: unknown): void {
  if (status !== expected) {
    const suffix = json === undefined ? '' : `（${errorCodeOf(json) ?? 'UNKNOWN'}）`
    throw new IntegrationError('STORAGE_VERIFY_FAILED', `${label} 预期 ${expected}，实际 ${status}${suffix}`)
  }
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new IntegrationError('STORAGE_VERIFY_FAILED', `${label} 响应不是对象`)
  return value
}

function parseTextJson(response: HttpResponse, label: string): Record<string, unknown> {
  try {
    return record(JSON.parse(response.text), label)
  } catch (error) {
    if (error instanceof IntegrationError) throw error
    throw new IntegrationError('STORAGE_VERIFY_FAILED', `${label} 响应不是合法 JSON`)
  }
}

type TokenMint = () => string

function tokenMinter(
  input: StorageVerifyInput,
  actor: 'primary' | 'second',
  namespace: string,
  actorId: string,
): TokenMint {
  return () =>
    signActorToken({
      manifest: input.manifest,
      runtimeSecrets: input.runtimeSecrets,
      actor,
      ownerNamespace: namespace,
      actorId,
      scope: FULL_SERVICE_SCOPE,
    }).token
}

function primaryNamespaceOf(runId: string): string {
  return `ns_${runId}_storage`
}

type UploadResult = {
  uploadId: string
  versionId: string
  status: string
  sha256: string
  partSizes: number[]
}

async function createUpload(
  input: StorageVerifyInput,
  mint: TokenMint,
  fileName: string,
  payload: Buffer,
): Promise<{ uploadId: string; grantUrl: string; partSizes: number[] }> {
  const response = await requestJson(`${input.platformBaseUrl}/v1/storage/uploads`, {
    method: 'POST',
    headers: bearer(mint()),
    bodyJson: { fileName, contentType: PNG_CONTENT_TYPE, byteSize: payload.length },
  })
  expectStatus(`创建上传 ${fileName}`, response.status, 201, response.json)
  const upload = record(record(response.json, '创建上传').upload, '上传记录')
  const uploadId = upload.uploadId
  const grantUrl = record(upload.uploadGrant, '上传授权').url
  if (typeof uploadId !== 'string' || typeof grantUrl !== 'string') {
    throw new IntegrationError('STORAGE_VERIFY_FAILED', '创建上传缺少 uploadId 或上传授权地址')
  }
  if (upload.partSizeBytes !== PART_SIZE || upload.partCount !== payload.length / PART_SIZE) {
    throw new IntegrationError('STORAGE_VERIFY_FAILED', '上传分片参数与测试存储配置不一致')
  }
  return { uploadId, grantUrl, partSizes: [] }
}

async function putParts(grantUrl: string, payload: Buffer, count: number): Promise<{ partSizes: number[] }> {
  const partSizes: number[] = []
  for (let partNumber = 1; partNumber <= count; partNumber += 1) {
    const slice = payload.subarray((partNumber - 1) * PART_SIZE, partNumber * PART_SIZE)
    const endpoint = new URL(grantUrl)
    endpoint.searchParams.set('partNumber', String(partNumber))
    const response = await requestRaw(
      endpoint.toString(),
      { method: 'PUT', headers: { 'content-type': PNG_CONTENT_TYPE }, body: slice },
      '上传授权',
    )
    const json = parseTextJson(response, `上传分片 ${partNumber}`)
    expectStatus(`上传分片 ${partNumber}`, response.status, 200, json)
    if (
      json.partNumber !== partNumber ||
      json.byteSize !== slice.length ||
      json.sha256 !== sha256Hex(slice)
    ) {
      throw new IntegrationError('STORAGE_VERIFY_FAILED', `上传分片 ${partNumber} 回执不符`)
    }
    partSizes.push(slice.length)
  }
  return { partSizes }
}

async function completeUpload(
  input: StorageVerifyInput,
  mint: TokenMint,
  uploadId: string,
  payload: Buffer,
  label: string,
): Promise<{ versionId: string; status: string; deduplicated: boolean }> {
  const digest = sha256Hex(payload)
  const response = await requestJson(`${input.platformBaseUrl}/v1/storage/uploads/${uploadId}/complete`, {
    method: 'POST',
    headers: bearer(mint()),
    bodyJson: { sha256: digest, byteSize: payload.length },
  })
  expectStatus(label, response.status, 201, response.json)
  const json = record(response.json, label)
  const version = record(json.version, `${label}版本`)
  if (version.status !== 'ready' || version.sha256 !== digest || version.byteSize !== payload.length) {
    throw new IntegrationError('STORAGE_VERIFY_FAILED', `${label}返回版本元数据不符`)
  }
  if (typeof version.versionId !== 'string') {
    throw new IntegrationError('STORAGE_VERIFY_FAILED', `${label}缺少 versionId`)
  }
  return { versionId: version.versionId, status: version.status, deduplicated: json.deduplicated === true }
}

async function uploadWithParts(
  input: StorageVerifyInput,
  mint: TokenMint,
  fileName: string,
  payload: Buffer,
): Promise<UploadResult> {
  const created = await createUpload(input, mint, fileName, payload)
  const { partSizes } = await putParts(created.grantUrl, payload, payload.length / PART_SIZE)
  const completed = await completeUpload(input, mint, created.uploadId, payload, `完成上传 ${fileName}`)
  return {
    uploadId: created.uploadId,
    versionId: completed.versionId,
    status: completed.status,
    sha256: sha256Hex(payload),
    partSizes,
  }
}

async function replayCompleteUpload(
  input: StorageVerifyInput,
  mint: TokenMint,
  uploadId: string,
  payload: Buffer,
  firstVersionId: string,
): Promise<{ status: number; sameVersion: boolean; deduplicated: boolean }> {
  const response = await requestJson(`${input.platformBaseUrl}/v1/storage/uploads/${uploadId}/complete`, {
    method: 'POST',
    headers: bearer(mint()),
    bodyJson: { sha256: sha256Hex(payload), byteSize: payload.length },
  })
  expectStatus('重放完成上传', response.status, 200, response.json)
  const json = record(response.json, '重放完成上传')
  const version = record(json.version, '重放版本')
  return {
    status: response.status,
    sameVersion: version.versionId === firstVersionId,
    deduplicated: json.deduplicated === true,
  }
}

async function issueReadGrant(
  input: StorageVerifyInput,
  mint: TokenMint,
  versionId: string,
): Promise<{ status: number; grantUrl: string | null; json: unknown }> {
  const response = await requestJson(`${input.platformBaseUrl}/v1/storage/assets/${versionId}/read-grants`, {
    method: 'POST',
    headers: bearer(mint()),
    bodyJson: { purpose: 'transfer' },
  })
  if (response.status !== 201) return { status: response.status, grantUrl: null, json: response.json }
  const grant = record(record(response.json, '读取授权').grant, '读取授权')
  return {
    status: response.status,
    grantUrl: typeof grant.url === 'string' ? grant.url : null,
    json: response.json,
  }
}

async function verifyReadFlow(
  input: StorageVerifyInput,
  mint: TokenMint,
  versionId: string,
  payload: Buffer,
): Promise<Record<string, unknown>> {
  const grant = await issueReadGrant(input, mint, versionId)
  expectStatus('签发读取授权', grant.status, 201, grant.json)
  if (grant.grantUrl === null) throw new IntegrationError('STORAGE_VERIFY_FAILED', '读取授权缺少 URL')
  const full = await requestRaw(grant.grantUrl, {}, '读取授权对象')
  expectStatus('读取完整对象', full.status, 200)
  const range = await requestRaw(grant.grantUrl, { headers: { range: 'bytes=2-9' } }, '读取范围对象')
  expectStatus('范围读取对象', range.status, 206)
  const outOfRange = await requestRaw(grant.grantUrl, { headers: { range: 'bytes=100-200' } }, '越界读取对象')
  expectStatus('越界范围读取', outOfRange.status, 416)
  const metadata = await requestJson(`${input.platformBaseUrl}/v1/storage/assets/${versionId}`, {
    headers: bearer(mint()),
  })
  expectStatus('读取版本元数据', metadata.status, 200, metadata.json)
  return {
    fullStatus: full.status,
    fullMatches: Buffer.from(full.bytes).equals(payload),
    rangeStatus: range.status,
    rangeContentRange: range.headers.get('content-range'),
    rangeMatches: Buffer.from(range.bytes).equals(payload.subarray(2, 10)),
    outOfRangeStatus: outOfRange.status,
    outOfRangeContentRange: outOfRange.headers.get('content-range'),
    metadataStatus: metadata.status,
    metadataState: record(record(metadata.json, '版本元数据').version, '版本').status,
  }
}

async function verifyWriteFlow(
  input: StorageVerifyInput,
  mint: TokenMint,
  payload: Buffer,
): Promise<Record<string, unknown>> {
  const issued = await requestJson(`${input.platformBaseUrl}/v1/storage/write-grants`, {
    method: 'POST',
    headers: bearer(mint()),
    bodyJson: { contentType: PNG_CONTENT_TYPE, maxBytes: 64 },
  })
  expectStatus('签发写入授权', issued.status, 201, issued.json)
  const issuedJson = record(issued.json, '写入授权')
  const grant = record(issuedJson.grant, '写入授权')
  if (typeof issuedJson.writeId !== 'string' || typeof grant.url !== 'string') {
    throw new IntegrationError('STORAGE_VERIFY_FAILED', '写入授权缺少 writeId 或 URL')
  }
  const put = await requestRaw(
    grant.url,
    { method: 'PUT', headers: { 'content-type': PNG_CONTENT_TYPE }, body: payload },
    '写入授权对象',
  )
  const putJson = parseTextJson(put, '写入对象')
  expectStatus('写入授权对象', put.status, 200, putJson)
  if (putJson.writeId !== issuedJson.writeId || putJson.sha256 !== sha256Hex(payload)) {
    throw new IntegrationError('STORAGE_VERIFY_FAILED', '写入回执与提交内容不符')
  }
  const complete = await requestJson(
    `${input.platformBaseUrl}/v1/storage/write-grants/${issuedJson.writeId}/complete`,
    {
      method: 'POST',
      headers: bearer(mint()),
      bodyJson: { sha256: sha256Hex(payload), fileName: 'grant-output.png' },
    },
  )
  expectStatus('完成写入授权', complete.status, 201, complete.json)
  const version = record(record(complete.json, '完成写入').version, '写入版本')
  if (version.status !== 'ready' || version.sha256 !== sha256Hex(payload)) {
    throw new IntegrationError('STORAGE_VERIFY_FAILED', '写入版本元数据不符')
  }
  return {
    putStatus: put.status,
    completeStatus: complete.status,
    versionId: version.versionId,
    status: version.status,
  }
}

type CrossScopeInput = {
  input: StorageVerifyInput
  primaryToken: TokenMint
  secondToken: TokenMint
  primary: UploadResult
  secondVersionId: string
  primaryPayload: Buffer
}

async function verifyCrossScope(payload: CrossScopeInput): Promise<Record<string, unknown>> {
  const { input, primaryToken, secondToken, primary, secondVersionId, primaryPayload } = payload
  const secondReadsPrimary = await issueReadGrant(input, secondToken, primary.versionId)
  expectStatus('第二应用为主应用版本签发读取授权', secondReadsPrimary.status, 403, secondReadsPrimary.json)
  const primaryReadsSecond = await issueReadGrant(input, primaryToken, secondVersionId)
  expectStatus('主应用为第二应用版本签发读取授权', primaryReadsSecond.status, 403, primaryReadsSecond.json)
  const primaryReadsSecondUpload = await requestJson(
    `${input.platformBaseUrl}/v1/storage/uploads/${primary.uploadId}`,
    { headers: bearer(secondToken()) },
  )
  expectStatus(
    '第二应用读取主应用上传会话',
    primaryReadsSecondUpload.status,
    403,
    primaryReadsSecondUpload.json,
  )
  const probeOnly = signActorToken({
    manifest: input.manifest,
    runtimeSecrets: input.runtimeSecrets,
    actor: 'primary',
    ownerNamespace: primaryNamespaceOf(input.runId),
    actorId: PRIMARY_ACTOR,
    scope: 'platform.probe',
  })
  const probeUpload = await requestJson(`${input.platformBaseUrl}/v1/storage/uploads`, {
    method: 'POST',
    headers: bearer(probeOnly.token),
    bodyJson: {
      fileName: 'probe-denied.png',
      contentType: PNG_CONTENT_TYPE,
      byteSize: primaryPayload.length,
    },
  })
  expectStatus('仅探针令牌创建上传', probeUpload.status, 403, probeUpload.json)
  return {
    secondReadsPrimaryStatus: secondReadsPrimary.status,
    secondReadsPrimaryCode: errorCodeOf(secondReadsPrimary.json) ?? null,
    primaryReadsSecondStatus: primaryReadsSecond.status,
    primaryReadsSecondCode: errorCodeOf(primaryReadsSecond.json) ?? null,
    crossUploadStatus: primaryReadsSecondUpload.status,
    probeUploadStatus: probeUpload.status,
    probeUploadCode: errorCodeOf(probeUpload.json) ?? null,
  }
}

export async function verifyStorage(input: StorageVerifyInput): Promise<Record<string, unknown>> {
  const primaryNamespace = primaryNamespaceOf(input.runId)
  const secondNamespace = secondNamespaceOf(input.runId)
  const primaryToken = tokenMinter(input, 'primary', primaryNamespace, PRIMARY_ACTOR)
  const secondToken = tokenMinter(input, 'second', secondNamespace, SECOND_ACTOR)
  const primaryPayload = syntheticPng('base008-sample!!')
  const secondPayload = syntheticPng('base008-second!!')
  const primary = await uploadWithParts(input, primaryToken, 'synthetic-upload.png', primaryPayload)
  const replay = await replayCompleteUpload(
    input,
    primaryToken,
    primary.uploadId,
    primaryPayload,
    primary.versionId,
  )
  const second = await uploadWithParts(input, secondToken, 'second-upload.png', secondPayload)
  const read = await verifyReadFlow(input, primaryToken, primary.versionId, primaryPayload)
  const write = await verifyWriteFlow(input, primaryToken, syntheticPng('base008-write!!!'))
  const cross = await verifyCrossScope({
    input,
    primaryToken,
    secondToken,
    primary,
    secondVersionId: second.versionId,
    primaryPayload,
  })
  return {
    upload: {
      status: primary.status,
      partSizeBytes: PART_SIZE,
      partSizes: primary.partSizes,
      sha256: primary.sha256,
      versionId: primary.versionId,
      replayStatus: replay.status,
      replaySameVersion: replay.sameVersion,
      replayDeduplicated: replay.deduplicated,
    },
    secondUpload: {
      status: second.status,
      partSizes: second.partSizes,
      sha256: second.sha256,
      versionId: second.versionId,
    },
    read,
    write,
    cross,
  }
}

export async function uploadBrowserVersion(
  input: StorageVerifyInput,
  namespace: string,
  actorId: string,
  fileName: string,
  marker: string,
) {
  const mint = tokenMinter(input, 'primary', namespace, actorId)
  const payload = syntheticPng(marker)
  const upload = await uploadWithParts(input, mint, fileName, payload)
  const read = await verifyReadFlow(input, mint, upload.versionId, payload)
  if (!read.fullMatches || !read.rangeMatches || read.metadataState !== 'ready')
    throw new IntegrationError('STORAGE_VERIFY_FAILED', '联调样片回读与上传内容不一致')
  return upload
}
