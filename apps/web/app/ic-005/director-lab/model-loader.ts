import { sha256Text } from './capture.ts'
import { normalizeForKind, parseObj, type Mesh } from './geometry.ts'
import type { AssetKind } from './model.ts'
import { MAX_STAGE_FILE_BYTES } from './model.ts'

export type LoadedModel = {
  mesh: Mesh
  bytes: number
  sha256: string
}

export type ExpectedModel = {
  sha256?: string
  bytes?: number
}

export async function loadModelText(
  text: string,
  kind: AssetKind,
  expected: ExpectedModel = {},
): Promise<LoadedModel> {
  const bytes = new TextEncoder().encode(text).length
  if (bytes === 0) throw new Error('模型文件为空')
  if (bytes > MAX_STAGE_FILE_BYTES) throw new Error('模型文件超过 512 KB 上限')
  const sha256 = await sha256Text(text)
  if (expected.sha256 !== undefined && expected.sha256 !== sha256) {
    throw new Error('模型文件摘要与保存版本不一致')
  }
  if (expected.bytes !== undefined && expected.bytes !== bytes) {
    throw new Error('模型文件字节数与保存版本不一致')
  }
  const mesh = normalizeForKind(parseObj(text), kind)
  return { mesh, bytes, sha256 }
}

export async function fetchModel(
  sourceRef: string,
  kind: AssetKind,
  expected: ExpectedModel = {},
): Promise<LoadedModel> {
  let response: Response
  try {
    response = await fetch(sourceRef, { cache: 'no-store' })
  } catch {
    throw new Error('模型文件请求失败：本机样例不可读')
  }
  if (!response.ok) throw new Error(`模型文件请求失败（HTTP ${response.status}）`)
  const text = await response.text()
  return loadModelText(text, kind, expected)
}
