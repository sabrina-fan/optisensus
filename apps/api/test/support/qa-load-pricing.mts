import assert from 'node:assert/strict'
import type { QaLoadEnvironment } from './qa-load-environment.mts'

// 压测工作域已有取帧账户。按业务调用分别配置转写和深度预算，走真实预留与结算。
export async function prepareLoadPricing(env: QaLoadEnvironment): Promise<void> {
  for (const [group, taskKind, operation, model] of [
    [env.groups.cy, 'speech', 'speech.transcribe', 'synthetic-transcription-v1'],
    [env.groups.ic, 'model_invocation', 'vision.depth', 'vendor-l-depth-v1'],
  ] as const) {
    const root = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/usage`
    const { cookie, userId } = group.account
    const terms = [
      { unit: 'provider_fee_micros', estimateAmount: 2400 },
      { unit: 'compute_ms', estimateAmount: 6000 },
    ]
    for (const { unit } of terms) {
      const account = await env.ctx.client.request(root + '/budgets', {
        method: 'PUT',
        cookie,
        body: { userId, model, unit, limitAmount: 1_000_000 },
      })
      assert.equal(account.status, 200, `${operation} ${unit} 合成预算设置失败 HTTP ${account.status}`)
    }
    const rule = await env.ctx.client.request(root + '/pricing-rules', {
      method: 'POST',
      cookie,
      body: {
        taskKind,
        operation,
        model,
        terms: terms.map((term) => ({ ...term, multiplierNumerator: 1, multiplierDenominator: 1 })),
      },
    })
    assert.equal(rule.status, 201, `${operation} 合成价目设置失败 HTTP ${rule.status}`)
  }
}
