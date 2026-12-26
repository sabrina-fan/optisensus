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
  const detail = parseUnifiedUsageDetail(input)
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
    deps: { models, traceId: 'trace-usage' } as Request['deps'],
    context: { userId: origin.actorId, scope: { ...origin, workspaceId: 'space-a', workbench: 'jm' } },
    task: task as Request['task'],
    record: { ...ids, origin } as Request['record'],
    intent: { kind: 'platform', ...ids, usageId: 'usage-a', releaseKind: 'cancelled', reason: 'cancelled' },
  })
  const result = { action: action.kind, measured: measuredMapOf(detail) }
  if (action.kind === 'review') return { ...result, reason: action.reason }
  return action.kind === 'settle' ? { ...result, feeMicros: action.measuredFeeMicros } : result
})
