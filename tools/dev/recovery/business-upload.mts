import { IntegrationError, isRecord, type JsonRecord } from '../integration/safety.mts'
import {
  businessRequest,
  expectStatus,
  projectBase,
  rawRequest,
  type BusinessScope,
} from './business-http.mts'

export type UploadTicket = {
  readonly uploadId: string
  readonly uploadGrantUrl: string
  readonly partSizeBytes: number
  readonly partCount: number
}

function validUpload(body: JsonRecord): UploadTicket | undefined {
  const upload = isRecord(body.upload) ? body.upload : undefined
  const grant = upload !== undefined && isRecord(upload.uploadGrant) ? upload.uploadGrant : undefined
  if (
    upload === undefined ||
    typeof upload.uploadId !== 'string' ||
    typeof upload.partSizeBytes !== 'number' ||
    typeof upload.partCount !== 'number' ||
    grant === undefined ||
    typeof grant.url !== 'string'
  ) {
    return undefined
  }
  return {
    uploadId: upload.uploadId,
    uploadGrantUrl: grant.url,
    partSizeBytes: upload.partSizeBytes,
    partCount: upload.partCount,
  }
}

export async function createAssetUpload(
  scope: BusinessScope,
  input: { fileName: string; contentType: string; byteSize: number },
): Promise<UploadTicket> {
  const response = await businessRequest(scope.baseUrl, `${projectBase(scope)}/assets/uploads`, {
    method: 'POST',
    cookie: scope.cookie,
    body: input,
  })
  const ticket = validUpload(expectStatus(response, [201], '创建素材上传'))
  if (ticket === undefined) {
    throw new IntegrationError('BUSINESS_RESPONSE_INVALID', '创建上传响应缺少分片或授权信息')
  }
  return ticket
}

export async function uploadAllParts(
  ticket: UploadTicket,
  bytes: Buffer,
  contentType: string,
  tlsCa?: string,
): Promise<void> {
  for (let index = 0; index < ticket.partCount; index += 1) {
    const partNumber = index + 1
    const slice = bytes.subarray(index * ticket.partSizeBytes, partNumber * ticket.partSizeBytes)
    const separator = ticket.uploadGrantUrl.includes('?') ? '&' : '?'
    const response = await rawRequest(`${ticket.uploadGrantUrl}${separator}partNumber=${partNumber}`, {
      method: 'PUT',
      body: slice,
      headers: { 'content-type': contentType },
      ...(tlsCa === undefined ? {} : { ca: tlsCa }),
    })
    if (response.status !== 200) {
      throw new IntegrationError(
        'ASSET_UPLOAD_FAILED',
        `素材分片 ${partNumber} 上传失败（${response.status}）：${response.text.slice(0, 200)}`,
      )
    }
  }
}

export type UploadedAsset = {
  readonly asset: JsonRecord
  readonly version: JsonRecord
  readonly reference: JsonRecord | null
  readonly versionId: string
  readonly sha256: string
  readonly byteSize: number
  readonly fileName: string
  readonly contentType: string
}

function uploadCompleteBody(input: {
  readonly sha256: string
  readonly name: string
  readonly category: string
  readonly purpose: string
  readonly assetId?: string
}): JsonRecord {
  return {
    sha256: input.sha256,
    name: input.name,
    category: input.category,
    purpose: input.purpose,
    ...(input.assetId === undefined ? {} : { assetId: input.assetId }),
  }
}

export async function uploadAsset(input: {
  readonly scope: BusinessScope
  readonly bytes: Buffer
  readonly sha256: string
  readonly fileName: string
  readonly contentType: string
  readonly name: string
  readonly category: string
  readonly purpose: string
  readonly assetId?: string
  readonly tlsCa?: string
}): Promise<UploadedAsset> {
  const ticket = await createAssetUpload(input.scope, {
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.bytes.length,
  })
  await uploadAllParts(ticket, input.bytes, input.contentType, input.tlsCa)
  const response = await businessRequest(
    input.scope.baseUrl,
    `${projectBase(input.scope)}/assets/uploads/${encodeURIComponent(ticket.uploadId)}/complete`,
    {
      method: 'POST',
      cookie: input.scope.cookie,
      body: uploadCompleteBody(input),
    },
  )
  const body = expectStatus(response, [201], '完成素材上传')
  const asset = isRecord(body.asset) ? body.asset : undefined
  const version = isRecord(body.version) ? body.version : undefined
  if (asset === undefined || version === undefined || typeof version.versionId !== 'string') {
    throw new IntegrationError('BUSINESS_RESPONSE_INVALID', '完成素材上传响应缺少素材或版本')
  }
  return {
    asset,
    version,
    reference: isRecord(body.reference) ? body.reference : null,
    versionId: version.versionId,
    sha256: input.sha256,
    byteSize: input.bytes.length,
    fileName: input.fileName,
    contentType: input.contentType,
  }
}
