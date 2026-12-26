import { runAdapter } from '../adapter.mts'
import type { UnifiedUsageDetail } from '../../../apps/api/src/unified-usage.ts'

const { parseUnifiedUsageDetail, measuredMapOf } = await import('../../../apps/api/src/unified-usage.ts')
const { resolvePlatformIntent } = await import('../../../apps/api/src/jm/budget-receipt.ts')
type Request = Parameters<typeof resolvePlatformIntent>[0]
type Input = Omit<UnifiedUsageDetail, 'assetVersionId' | 'receipts'> & {
  receipts: Pick<
    UnifiedUsageDetail['receipts'][number],
    'receiptId' | 'usageId' | 'sequence' | 'outcome' | 'meters'
  >[]
}

await runAdapter(async (input: Input) => {
  // 旧合成输入把供应商任务号放在 executionId。按 MP-010 转到每张收据，保留原用量编号和计量项。
  const detail = parseUnifiedUsageDetail({
    ...input,
    executionId: null,
    assetVersionId: null,
    receipts: input.receipts.map((receipt) => ({
      ...receipt,
      executionId: null,
      provider: 'synthetic',
      providerRequestId: input.executionId,
      receiptKey: `model:${input.subjectId}`,
    })),
  })
  if (!detail) return { accepted: false }
  const origin = { ownerNamespace: 'namespace-a', projectId: 'project-a', actorId: 'actor-a' }
  const ids = { invocationId: 'call-a', providerRequestId: 'job-a' }
  // 只提供用量读取边界，决策由业务入口完成。
  const models: Pick<Request['deps']['models'], 'getUsageDetail'> = { getUsageDetail: async () => detail }
  const task: Pick<Request['task'], 'id' | 'ownerNamespace' | 'projectId'> = {
    id: 'task-a',
    ownerNamespace: origin.ownerNamespace,
    projectId: origin.projectId,
  }
  const action = await resolvePlatformIntent({
    deps: { models, traceId: 'trace-usage' },
    context: { userId: origin.actorId, scope: { ...origin, workspaceId: 'space-a', workbench: 'jm' } },
    task,
    record: { ...ids, origin },
    intent: { kind: 'platform', ...ids, usageId: 'usage-a', releaseKind: 'cancelled', reason: 'cancelled' },
  })
  const result = { action: action.kind, measured: measuredMapOf(detail) }
  if (action.kind === 'review') return { ...result, reason: action.reason }
  return action.kind === 'settle' ? { ...result, feeMicros: action.measuredFeeMicros } : result
})
