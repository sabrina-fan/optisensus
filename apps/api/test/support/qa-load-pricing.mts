import { createApiClient } from './identity-http-client.mts'
import { configureTestModelBudget } from './model-budget-test-api.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

// 在严格预算模式下按授权目录配置合成档案，压测与工作台共用同一公开计价入口。
export async function configureLoadModels(
  apiBase: string,
  group: SyntheticGroup,
  operation: 'speech.transcribe' | 'vision.depth',
  keys: readonly string[],
): Promise<void> {
  const { account, workspaceId, workbench } = group
  const catalog = await createApiClient(apiBase).request(
    `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/models/capabilities?purpose=${operation}`,
    { cookie: account.cookie },
  )
  if (catalog.status !== 200) throw new Error(`容量测试未取得 ${operation} 目录：${catalog.status}`)
  const { profiles } = catalog.body as { profiles: { profileKey: string; modelId: string }[] }
  for (const key of keys) {
    const profile = profiles.find((row) => row.profileKey === key)
    if (!profile) throw new Error(`容量测试缺少档案 ${key}`)
    await configureTestModelBudget(apiBase, account, {
      workspaceId,
      workbench,
      model: profile.modelId,
      terms: [
        { unit: 'provider_fee_micros', estimateAmount: 2400 },
        { unit: 'compute_ms', estimateAmount: 6000 },
      ],
      operation,
      taskKind: operation === 'speech.transcribe' ? 'speech' : 'model_invocation',
    })
  }
}
