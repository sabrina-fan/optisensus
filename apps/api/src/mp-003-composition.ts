import {
  validateJobRequestV3,
  type ConcatJobRequestV3,
  type ConcatOutputV3,
  type CropRegionV3,
  type PlatformContext,
  type ReadGrantV3,
  type WriteGrantV3,
} from './mp-003-contract.ts'

export type ShotSpec = {
  readonly shotId: string
  readonly assetVersionId: string
  readonly objectVersion: string
  readonly sha256: string
  readonly byteSize: number
  readonly width: number
  readonly height: number
  readonly fps: { readonly numerator: number; readonly denominator: number }
  readonly hasAudio: boolean
}

type CompositionFailureCode =
  | 'NO_SHOTS'
  | 'DUPLICATE_SHOT'
  | 'UNKNOWN_SHOT'
  | 'DUPLICATE_SELECTION'
  | 'TOO_FEW_SHOTS'
  | 'TOO_MANY_SHOTS'
  | 'INVALID_SHOT'
  | 'INVALID_TARGET'
  | 'INVALID_CROP'
  | 'TARGET_REQUIRED'
  | 'INCOMPATIBLE_COPY'
  | 'COPY_WITH_CROP_UNSUPPORTED'
  | 'GRANT_SOURCE_MISMATCH'
  | 'INVALID_REQUEST'

type CompositionFailure = {
  readonly ok: false
  readonly code: CompositionFailureCode
  readonly reason: string
  readonly errors?: readonly string[]
}

export type ShotSelection = { readonly ok: true; readonly shots: readonly ShotSpec[] } | CompositionFailure

export function selectShots(
  allShots: readonly ShotSpec[],
  selectedShotIds?: readonly string[],
): ShotSelection {
  if (allShots.length === 0) return { ok: false, code: 'NO_SHOTS', reason: '没有可用镜头' }
  const seen = new Set<string>()
  for (const shot of allShots) {
    if (seen.has(shot.shotId)) {
      return { ok: false, code: 'DUPLICATE_SHOT', reason: `镜头编号重复: ${shot.shotId}` }
    }
    seen.add(shot.shotId)
  }
  if (selectedShotIds === undefined) return { ok: true, shots: [...allShots] }
  if (selectedShotIds.length === 0) return { ok: false, code: 'NO_SHOTS', reason: '未选择镜头' }
  const selected = new Set<string>()
  for (const id of selectedShotIds) {
    if (selected.has(id)) {
      return { ok: false, code: 'DUPLICATE_SELECTION', reason: `镜头重复选择: ${id}` }
    }
    if (!seen.has(id)) return { ok: false, code: 'UNKNOWN_SHOT', reason: `未知镜头: ${id}` }
    selected.add(id)
  }
  return { ok: true, shots: allShots.filter((shot) => selected.has(shot.shotId)) }
}

function positiveInt(value: unknown, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max
}

function validShot(shot: ShotSpec): boolean {
  return (
    shot.shotId.length > 0 &&
    shot.assetVersionId.length > 0 &&
    shot.objectVersion.length > 0 &&
    /^[0-9a-f]{64}$/u.test(shot.sha256) &&
    positiveInt(shot.byteSize) &&
    positiveInt(shot.width, 8192) &&
    positiveInt(shot.height, 8192) &&
    positiveInt(shot.fps.numerator) &&
    positiveInt(shot.fps.denominator) &&
    typeof shot.hasAudio === 'boolean'
  )
}

function sameFps(a: ShotSpec['fps'], b: ShotSpec['fps']): boolean {
  return a.numerator * b.denominator === b.numerator * a.denominator
}

function sameSpec(shots: readonly ShotSpec[]): boolean {
  const first = shots[0]!
  return shots.every(
    (shot) =>
      shot.width === first.width &&
      shot.height === first.height &&
      shot.hasAudio === first.hasAudio &&
      sameFps(shot.fps, first.fps),
  )
}

function validCrop(region: CropRegionV3): boolean {
  return (
    Number.isSafeInteger(region.x) &&
    Number.isSafeInteger(region.y) &&
    region.x >= 0 &&
    region.y >= 0 &&
    positiveInt(region.width, 8192) &&
    region.width >= 2 &&
    region.width % 2 === 0 &&
    positiveInt(region.height, 8192) &&
    region.height >= 2 &&
    region.height % 2 === 0
  )
}

export type ConcatPlanOptions = {
  readonly mode?: 'auto' | 'copy' | 'transcode'
  readonly width?: number
  readonly height?: number
  readonly fps?: number
  readonly fit?: 'contain' | 'stretch'
  readonly crop?: CropRegionV3
}

type ConcatPlan = {
  readonly output: ConcatOutputV3
  readonly shots: readonly ShotSpec[]
}

export type ConcatPlanResult = { readonly ok: true; readonly plan: ConcatPlan } | CompositionFailure

function validateConcatInputs(
  shots: readonly ShotSpec[],
  options: ConcatPlanOptions,
): CompositionFailure | undefined {
  if (shots.length < 2) return { ok: false, code: 'TOO_FEW_SHOTS', reason: '拼接至少需要两个镜头' }
  if (shots.length > 8) return { ok: false, code: 'TOO_MANY_SHOTS', reason: '拼接最多支持八个镜头' }
  if (shots.some((shot) => !validShot(shot))) {
    return { ok: false, code: 'INVALID_SHOT', reason: '镜头规格不完整' }
  }
  if (options.crop !== undefined) {
    if (!validCrop(options.crop)) return { ok: false, code: 'INVALID_CROP', reason: '裁切区域无效' }
    if (
      shots.some(
        (shot) =>
          options.crop!.x + options.crop!.width > shot.width ||
          options.crop!.y + options.crop!.height > shot.height,
      )
    ) {
      return { ok: false, code: 'INVALID_CROP', reason: '裁切区域超出镜头展示尺寸' }
    }
  }
  return undefined
}

type TranscodeTargetResult = { readonly ok: true; readonly output: ConcatOutputV3 } | CompositionFailure

function validEvenTargetDimension(value: unknown): boolean {
  return positiveInt(value, 4096) && value >= 2 && value % 2 === 0
}

function validFit(fit: string): fit is 'contain' | 'stretch' {
  return fit === 'contain' || fit === 'stretch'
}

function transcodeTargetError(width: number, height: number, fps: number): CompositionFailure | undefined {
  if (!validEvenTargetDimension(width) || !validEvenTargetDimension(height) || !positiveInt(fps, 120)) {
    return { ok: false, code: 'INVALID_TARGET', reason: '转码目标规格无效' }
  }
  return undefined
}

function transcodeOutput(options: ConcatPlanOptions): TranscodeTargetResult {
  const { width, height, fps } = options
  if (width === undefined || height === undefined || fps === undefined) {
    return { ok: false, code: 'TARGET_REQUIRED', reason: '转码拼接必须声明输出宽高与帧率' }
  }
  const targetError = transcodeTargetError(width, height, fps)
  if (targetError !== undefined) return targetError
  const fit = options.fit ?? 'contain'
  if (!validFit(fit)) {
    return { ok: false, code: 'INVALID_TARGET', reason: '适配模式无效' }
  }
  if (options.crop !== undefined && !validCrop(options.crop)) {
    return { ok: false, code: 'INVALID_CROP', reason: '裁切区域无效' }
  }
  return {
    ok: true,
    output: {
      mode: 'transcode',
      format: 'mp4',
      width,
      height,
      fps,
      fit,
      ...(options.crop === undefined ? {} : { crop: options.crop }),
    },
  }
}

function copyPlan(shots: readonly ShotSpec[], options: ConcatPlanOptions): ConcatPlanResult | undefined {
  const mode = options.mode ?? 'auto'
  const compatible = sameSpec(shots)
  if (mode === 'copy') {
    if (!compatible) return { ok: false, code: 'INCOMPATIBLE_COPY', reason: '输入规格不一致，不能直拼' }
    if (options.crop !== undefined) {
      return { ok: false, code: 'COPY_WITH_CROP_UNSUPPORTED', reason: '直拼不支持裁切' }
    }
    return { ok: true, plan: { output: { mode: 'copy', format: 'mp4' }, shots: [...shots] } }
  }
  if (mode === 'auto' && compatible && options.crop === undefined) {
    return { ok: true, plan: { output: { mode: 'copy', format: 'mp4' }, shots: [...shots] } }
  }
  return undefined
}

export function planConcat(shots: readonly ShotSpec[], options: ConcatPlanOptions = {}): ConcatPlanResult {
  const invalid = validateConcatInputs(shots, options)
  if (invalid !== undefined) return invalid
  const copied = copyPlan(shots, options)
  if (copied !== undefined) return copied
  const target = transcodeOutput(options)
  if (!target.ok) return target
  return { ok: true, plan: { output: target.output, shots: [...shots] } }
}

export type ConcatJobInput = {
  readonly context: PlatformContext
  readonly idempotencyKey: string
  readonly assetVersionId: string
  readonly shots: readonly ShotSpec[]
  readonly selectedShotIds?: readonly string[]
  readonly readGrantFor: (shot: ShotSpec, index: number) => ReadGrantV3
  readonly writeGrant: WriteGrantV3
  readonly options?: ConcatPlanOptions
}

export type ConcatJobResult =
  | { readonly ok: true; readonly request: ConcatJobRequestV3; readonly plan: ConcatPlan }
  | CompositionFailure

function grantMatchesShot(grant: ReadGrantV3, shot: ShotSpec): boolean {
  return (
    grant.role === 'source' &&
    grant.objectVersion === shot.objectVersion &&
    grant.sha256 === shot.sha256 &&
    grant.byteSize === shot.byteSize
  )
}

export function buildConcatJob(input: ConcatJobInput): ConcatJobResult {
  const selection = selectShots(input.shots, input.selectedShotIds)
  if (!selection.ok) return selection
  const planned = planConcat(selection.shots, input.options)
  if (!planned.ok) return planned
  if (input.writeGrant.contentType !== 'video/mp4') {
    return { ok: false, code: 'INVALID_REQUEST', reason: '拼接输出必须为 video/mp4' }
  }
  const readGrants: ReadGrantV3[] = []
  for (const [index, shot] of selection.shots.entries()) {
    const grant = input.readGrantFor(shot, index)
    if (!grantMatchesShot(grant, shot)) {
      return {
        ok: false,
        code: 'GRANT_SOURCE_MISMATCH',
        reason: `镜头 ${shot.shotId} 的读授权与版本元数据不一致`,
      }
    }
    readGrants.push(grant)
  }
  const request: ConcatJobRequestV3 = {
    contractVersion: '0.3.0',
    operation: 'media.concat',
    context: input.context,
    idempotencyKey: input.idempotencyKey,
    assetVersionId: input.assetVersionId,
    transfer: { readGrants, writeGrant: input.writeGrant },
    output: planned.plan.output,
  }
  const errors = validateJobRequestV3(request)
  if (errors.length > 0) {
    return { ok: false, code: 'INVALID_REQUEST', reason: '拼接请求未通过校验', errors }
  }
  return { ok: true, request, plan: planned.plan }
}
