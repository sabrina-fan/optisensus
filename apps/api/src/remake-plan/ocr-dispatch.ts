import type { BudgetedCallService } from '../budgeted-call.service.js'
import { detailReader } from '../model-gateway-budget.ts'
import type { ModelInvocationView } from '../mp-005-views.ts'
import { AccessError } from '../access-policy.ts'
import { randomUUID } from 'node:crypto'
import { completePlatformWrite, issuePlatformWriteGrant } from '../asset-preview-write-platform.ts'
import { putUploadPart } from '../imports-upload.ts'
import { parseOcrOutput } from '../mp-005-ocr.ts'
import type { ModelGatewayApi } from '../platform-gateway-types.ts'
import type { PlatformAssetsClient, PlatformCaller } from '../platform-assets.client.ts'
import { sha256Hex } from '../popost/canonical.ts'
import { conflict, type AnalysisWork } from './acceptance.ts'
import { RemakePlanError } from './errors.ts'
import { captionLines, OCR_MIN_CONFIDENCE } from './ocr.ts'
import type { RemakePlanHttpScope, OcrDispatch } from './types.ts'

export type OcrFrame = {
  actor: RemakePlanHttpScope
  pngBytes: Buffer
  fileName: string
  frameTimeMs: number
  profileKey: string
  work: AnalysisWork
  index: number
}

async function stage(
  frame: OcrFrame,
  assets: PlatformAssetsClient,
  caller: PlatformCaller,
): Promise<OcrDispatch> {
  const contentType = 'image/png'
  const maxBytes = frame.pngBytes.length
  const grant = await issuePlatformWriteGrant(assets, caller, {
    contentType,
    maxBytes,
    retentionClass: 'temp',
  })
  if (
    grant.contentType !== contentType ||
    grant.maxBytes !== maxBytes ||
    !(await putUploadPart(grant.url, frame.pngBytes, contentType))
  ) {
    throw new RemakePlanError('REMAKE_PLAN_PLATFORM_FAILED', 'OCR 样片上传失败')
  }
  const digest = sha256Hex(frame.pngBytes)
  const { version } = await completePlatformWrite(assets, caller, grant.writeId, {
    sha256: digest,
    fileName: frame.fileName,
  })
  if (
    version.sha256 !== digest ||
    version.byteSize !== maxBytes ||
    version.contentType !== contentType ||
    version.status !== 'ready'
  ) {
    throw new RemakePlanError('REMAKE_PLAN_PLATFORM_FAILED', 'OCR 样片校验失败')
  }
  return {
    assetVersionId: version.versionId,
    digest,
    frameTimeMs: frame.frameTimeMs,
    key: 'remake-ocr-' + randomUUID(),
  }
}

type DispatchContext = {
  model: ModelGatewayApi
  caller: PlatformCaller
  trace: string
  budget: BudgetedCallService
}

async function send(
  frame: OcrFrame,
  record: OcrDispatch,
  { model, caller, trace }: DispatchContext,
  beforeResubmit?: () => Promise<void>,
) {
  const { invocation } = await model.submitInvocation(
    caller,
    {
      purpose: 'vision.ocr',
      profileKey: frame.profileKey,
      idempotencyKey: record.key,
      parameters: {},
      input: {
        ocr: {
          sample: { assetVersionId: record.assetVersionId, digest: record.digest, mediaType: 'image/png' },
          frameTimeMs: record.frameTimeMs,
          minConfidence: OCR_MIN_CONFIDENCE,
        },
      },
    },
    trace,
    beforeResubmit,
  )
  return invocation
}

function pending(): never {
  throw new RemakePlanError('REMAKE_PLAN_ANALYSIS_PENDING', 'OCR 受理结果待确认，请按原请求继续查询')
}

async function query(id: string, { model, caller, trace }: DispatchContext) {
  try {
    return await model.getInvocation(caller, id, trace)
  } catch (error) {
    if (error instanceof AccessError && error.code === 'MODEL_INVOCATION_NOT_FOUND') pending()
    throw error
  }
}

async function recover(frame: OcrFrame, record: OcrDispatch, ctx: DispatchContext) {
  if (record.invocationId) return query(record.invocationId, ctx)
  const { model, caller, trace, budget } = ctx
  const found = await budget.recoverModelInvocation(
    { scope: frame.actor, userId: frame.actor.userId, operation: 'vision.ocr', idempotencyKey: record.key },
    async () => {
      const receipt = await model.lookupInvocation(caller, record.key, trace)
      verifyReceipt(receipt, frame, record)
      return receipt
    },
    detailReader(model, caller, trace),
  )
  if (found) return found
  // 仅按键明确查无受理且原预留允许时补交。先持久化次数，跨进程也只补一次。
  if (record.resubmitted) pending()
  return send(frame, record, ctx, async () => {
    record.resubmitted = true
    await frame.work.save()
  })
}

function verifyReceipt(result: ModelInvocationView, frame: OcrFrame, record: OcrDispatch) {
  if (
    result.purpose !== 'vision.ocr' ||
    result.profileKey !== frame.profileKey ||
    (record.invocationId && result.invocationId !== record.invocationId)
  )
    conflict()
}

function inProgress(result: ModelInvocationView) {
  return result.status === 'pending' || result.status === 'running'
}

export async function recognizeFrame(frame: OcrFrame, assets: PlatformAssetsClient, ctx: DispatchContext) {
  const prior = frame.work.state.ocr[frame.index]
  const record = prior ?? (await stage(frame, assets, ctx.caller))
  if (record.frameTimeMs !== frame.frameTimeMs || record.digest !== sha256Hex(frame.pngBytes)) conflict()
  if (!prior) {
    frame.work.state.ocr.push(record)
    await frame.work.save()
  }
  let result = prior ? await recover(frame, record, ctx) : await send(frame, record, ctx)
  verifyReceipt(result, frame, record)
  if (!record.invocationId) {
    record.invocationId = result.invocationId
    await frame.work.save()
  }
  if (!prior && inProgress(result)) {
    result = await query(record.invocationId, ctx)
    verifyReceipt(result, frame, record)
  }
  return parseReceipt(result, record.frameTimeMs)
}

function parseReceipt(result: ModelInvocationView, frameTimeMs: number) {
  if (inProgress(result) || result.status === 'unknown') pending()
  if (result.status !== 'succeeded') return { lines: [], blocked: result.error?.code ?? 'MODEL_OCR_BLOCKED' }
  const parsed = parseOcrOutput(result.output, frameTimeMs)
  if (!parsed) return { lines: [], blocked: 'MODEL_OCR_OUTPUT_INVALID' }
  return { lines: captionLines(parsed.lines), blocked: null }
}
