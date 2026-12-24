import type { ApiResponse } from './identity-http-client.mts'
import type { RemakeFrameView, RemakeReferenceView } from './remake-http-harness-types.mts'

export function syntheticVideo(seed: number, length = 64): Buffer {
  const bytes = Buffer.alloc(length, (seed % 200) + 20)
  Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex').copy(bytes, 0)
  if (length >= 32) bytes.writeUInt32BE(seed >>> 0, 28)
  return bytes
}

type RemakeBody = { status?: string; reference?: RemakeReferenceView; references?: RemakeReferenceView[] }
type FrameBody = { status?: string; frame?: RemakeFrameView; frames?: RemakeFrameView[] }

export function referenceOf(response: ApiResponse, status: number): RemakeReferenceView {
  if (response.status !== status) {
    throw new Error(`参考片响应异常 ${response.status}: ${response.text}`)
  }
  const body = response.body as RemakeBody
  if (body.status !== 'ok' || !body.reference) throw new Error(`参考片响应缺失: ${response.text}`)
  return body.reference
}

export function referencesOf(response: ApiResponse, status = 200): RemakeReferenceView[] {
  if (response.status !== status) {
    throw new Error(`参考片列表响应异常 ${response.status}: ${response.text}`)
  }
  const body = response.body as RemakeBody
  if (body.status !== 'ok' || !Array.isArray(body.references)) {
    throw new Error(`参考片列表缺失: ${response.text}`)
  }
  return body.references
}

export function frameOf(response: ApiResponse, status: number): RemakeFrameView {
  if (response.status !== status) {
    throw new Error(`取帧响应异常 ${response.status}: ${response.text}`)
  }
  const body = response.body as FrameBody
  if (body.status !== 'ok' || !body.frame) throw new Error(`取帧响应缺失: ${response.text}`)
  return body.frame
}

export function framesOf(response: ApiResponse, status = 200): RemakeFrameView[] {
  if (response.status !== status) {
    throw new Error(`取帧列表响应异常 ${response.status}: ${response.text}`)
  }
  const body = response.body as FrameBody
  if (body.status !== 'ok' || !Array.isArray(body.frames)) {
    throw new Error(`取帧列表缺失: ${response.text}`)
  }
  return body.frames
}

export function assertNoRemakeLeaks(value: unknown, label = '响应'): void {
  const text =
    typeof value === 'object' && value !== null && 'text' in value
      ? String((value as { text: unknown }).text)
      : JSON.stringify(value)
  for (const field of [
    'ownerNamespace',
    'owner_namespace',
    'createdByUserId',
    'created_by_user_id',
    'objectKey',
    'object_key',
    'http://',
    'https://',
    'media-grants',
    '/v1/cos/',
  ]) {
    if (text.includes(field)) throw new Error(`${label} 不得包含 ${field}: ${text}`)
  }
}
