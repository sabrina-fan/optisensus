import type { ModelInvocationInput } from '../mp-005-contract.ts'
import { legacyMicros } from '../budget-cny.ts'
import { JM_MODEL_PURPOSE, type JmTaskRecord } from './types.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { JmError } from './errors.ts'
import type { JmGenerationRecord } from './generation-types.ts'

function invocationInputOf(record: JmGenerationRecord): ModelInvocationInput {
  return {
    purpose: JM_MODEL_PURPOSE,
    profileKey: record.profileKey,
    expectedModel: { modelId: record.modelId, configVersion: record.configVersion },
    idempotencyKey: record.modelIdempotencyKey,
    parameters: record.parameters,
    input: {
      generation: {
        kind: 'video',
        references: record.references.map((reference) => ({
          role: reference.role,
          sample: {
            assetVersionId: reference.platformVersionId,
            digest: reference.digest,
            mediaType: reference.mediaType,
          },
        })),
        aspectRatio: record.aspectRatio,
        resolution: record.resolution,
        count: 1,
      },
    },
  }
}

export async function quoteVersion(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  key: string,
  estimate: number,
) {
  if (task.feeCurrency !== 'CNY') return {}
  const record = task.generationState?.records.find((r) => r.budgetRequestKey === key)
  // 独立占额没有调用参数，不能用于生成提交。
  if (!record) return {}
  const quote = await deps.models.quoteCost?.(callerOf(context), invocationInputOf(record), deps.traceId)
  if (!quote?.priceVersion || !sameEstimate(quote.estimatedCny, estimate))
    throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '平台报价与分段估价不一致，请重新核价')
  return { expectedPriceVersion: quote.priceVersion }
}

export function pricedInvocation(task: JmTaskRecord, record: JmGenerationRecord): ModelInvocationInput {
  const input = invocationInputOf(record)
  if (task.feeCurrency !== 'CNY') return input
  const req = task.budgetRequests.find((r) => r.idempotencyKey === record.budgetRequestKey)
  if (!req?.expectedPriceVersion || req.feeCurrency !== 'CNY')
    throw new JmError('JM_BUDGET_STATE_INVALID', '缺少人民币预留报价，禁止提交')
  return { ...input, expectedPriceVersion: req.expectedPriceVersion }
}

function sameEstimate(amount: unknown, estimate: number) {
  try {
    return legacyMicros(amount, undefined) === estimate
  } catch (error) {
    if (error instanceof RangeError) return false
    throw error
  }
}
