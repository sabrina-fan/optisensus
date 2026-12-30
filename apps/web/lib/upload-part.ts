import {
  uploadFailure,
  UploadPartError,
  invalidGrant,
  requireCurrent,
  directGrant,
  signedTarget,
  type PartGrant,
} from './upload-grant.ts'
import { readJsonRecord } from './identity-client.ts'
import { sha256OfBlob } from './upload-stream.ts'

const isolated: RequestInit = {
  credentials: 'omit',
  redirect: 'error',
  cache: 'no-store',
  referrerPolicy: 'no-referrer',
  referrer: '',
}

async function send(url: string, init: RequestInit) {
  return fetch(url, { ...isolated, ...init, signal: AbortSignal.timeout(60_000) })
}

async function post(url: string, body: string) {
  const response = await send(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
  if (response.status !== 200) throw uploadFailure(response.status, await readJsonRecord(response))
  return (await readJsonRecord(response)) ?? invalidGrant()
}

async function proxyPart(grant: PartGrant, partNumber: number, contentType: string, part: Blob) {
  const url = grant.url + (grant.url.includes('?') ? '&' : '?') + 'partNumber=' + partNumber
  const response = await send(url, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: part,
  })
  await response.body?.cancel().catch(() => undefined)
  if (!response.ok) throw uploadFailure(response.status)
}

async function directPart(grant: PartGrant, partNumber: number, contentType: string, part: Blob) {
  const url = grant.url + '&partNumber=' + partNumber
  const sha256 = await sha256OfBlob(part)
  requireCurrent(grant.expiresAt)
  const body = JSON.stringify({ sha256, byteSize: part.size, contentType })
  const prepared = await post(url + '&action=prepare', body)
  const target = signedTarget(prepared.direct, contentType, requireCurrent(grant.expiresAt))
  const headers = { 'content-type': contentType, 'x-cos-forbid-overwrite': 'true' }
  const put = await send(target, { method: 'PUT', headers, body: part })
  await put.body?.cancel().catch(() => undefined)
  if (!put.ok && put.status !== 409 && put.status !== 412) throw uploadFailure(put.status)
  requireCurrent(grant.expiresAt)
  const receipt = await post(url + '&action=confirm', body)
  if (receipt.partNumber !== partNumber || receipt.byteSize !== part.size || receipt.sha256 !== sha256)
    throw new UploadPartError('UPLOAD_PART_MISMATCH', '上传分片核验失败')
}

export async function sendUploadPart(
  grant: PartGrant,
  partNumber: number,
  contentType: string,
  chunk: Blob | Uint8Array,
): Promise<void> {
  try {
    const direct = directGrant(grant)
    const part = chunk instanceof Blob ? chunk : new Blob([new Uint8Array(chunk)])
    if (!Number.isSafeInteger(partNumber) || partNumber < 1 || !part.size || !contentType) invalidGrant()
    if (!direct) return await proxyPart(grant, partNumber, contentType, part)
    return await directPart(grant, partNumber, contentType, part)
  } catch (error) {
    if (error instanceof UploadPartError) throw error
    throw new UploadPartError('UPLOAD_INTERRUPTED', '分片上传中断，请检查网络', 0, true)
  }
}
