import { accessFail } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import { normalizedContentType } from './asset-views.js'
import { isRecord, type ModelOcrSubmission } from './mp-005-contract.js'

type ModelOcrLine = {
  readonly frameTimeMs: number
  readonly text: string
  readonly box: readonly [number, number, number, number]
  readonly confidence: number
}

export type ModelOcrOutput = {
  readonly frameTimeMs: number
  readonly lines: readonly ModelOcrLine[]
}

export type ModelOcrPlatformInput = {
  readonly ocr: {
    readonly sample: {
      readonly assetVersionId: string
      readonly digest: string
      readonly mediaType: string
    }
    readonly frameTimeMs: number
    readonly minConfidence: number
  }
}

type OcrScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
}

function denySample(): never {
  accessFail('ASSET_FORBIDDEN', '素材不存在或无权访问', 403, 'asset_forbidden')
}

export async function resolveOcrInput(
  store: AssetStore,
  scope: OcrScope,
  submission: ModelOcrSubmission,
): Promise<ModelOcrPlatformInput> {
  const asset = await store.assetById(submission.assetId, scope.workspaceId, scope.ownerNamespace)
  if (!asset || asset.status !== 'active') denySample()
  const reference = await store.referenceFor(
    scope.projectId,
    asset.id,
    scope.workspaceId,
    scope.ownerNamespace,
  )
  const owned = asset.projectId === scope.projectId
  const referenced = reference !== null && reference.state === 'active'
  if (!owned && !referenced) denySample()
  const links = await store.versionLinksForAsset(asset.id, scope.workspaceId, scope.ownerNamespace)
  const link = links.find((item) => item.platformVersionId === submission.versionId)
  if (!link) denySample()
  if (!owned && referenced && reference.platformVersionId !== link.platformVersionId) denySample()
  return {
    ocr: {
      sample: {
        assetVersionId: link.platformVersionId,
        digest: link.sha256,
        mediaType: normalizedContentType(link.contentType),
      },
      frameTimeMs: submission.frameTimeMs,
      minConfidence: submission.minConfidence,
    },
  }
}

function hasControl(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) as number
    if (code <= 0x08 || code === 0x0b || code === 0x0c) return true
    if ((code >= 0x0e && code <= 0x1f) || code === 0x7f) return true
  }
  return false
}

function finiteBox(value: unknown): readonly number[] | undefined {
  if (!Array.isArray(value) || value.length !== 4) return undefined
  const numbers = value.every((item) => typeof item === 'number' && Number.isFinite(item))
  return numbers ? value : undefined
}

function validOrigin(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x <= 1 && y <= 1
}

function parseBox(value: unknown): readonly [number, number, number, number] | undefined {
  const values = finiteBox(value)
  if (values === undefined) return undefined
  const [x, y, w, h] = values as [number, number, number, number]
  if (!validOrigin(x, y) || w <= 0 || h <= 0) return undefined
  if (x + w > 1.000001 || y + h > 1.000001) return undefined
  return [x, y, w, h]
}

function parseText(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) return undefined
  if (value.trim().length === 0 || hasControl(value)) return undefined
  return value
}

function parseLine(value: unknown, frameTimeMs: number): ModelOcrLine | undefined {
  if (!isRecord(value)) return undefined
  const text = parseText(value.text)
  const box = parseBox(value.box)
  if (text === undefined || box === undefined) return undefined
  const confidence = value.confidence
  if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    return undefined
  }
  if (value.frameTimeMs !== frameTimeMs) return undefined
  return { frameTimeMs, text, box, confidence }
}

export function parseOcrOutput(value: unknown, expectedFrameTimeMs: number): ModelOcrOutput | undefined {
  if (!isRecord(value) || value.frameTimeMs !== expectedFrameTimeMs) return undefined
  if (!Array.isArray(value.lines) || value.lines.length > 200) return undefined
  const lines: ModelOcrLine[] = []
  for (const item of value.lines) {
    const line = parseLine(item, expectedFrameTimeMs)
    if (line === undefined) return undefined
    lines.push(line)
  }
  return { frameTimeMs: expectedFrameTimeMs, lines }
}
