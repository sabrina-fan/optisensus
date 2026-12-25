import assert from 'node:assert/strict'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import { permissionApiRequest } from './permissions-web-api.mts'
import type { EditorRuntime } from './editor-web-infra.mts'

type FreeSeedRuntime = Pick<EditorRuntime, 'api' | 'modelsSimulator'>

export async function seedFreeCreation(
  runtime: FreeSeedRuntime,
  namespace: string,
  cookie: string,
  workspaceId: string,
): Promise<void> {
  const simulator = runtime.modelsSimulator
  assert.ok(simulator, '自由创作浏览器测试需要模型模拟器')
  const profiles = [
    { profileKey: 'free-default', modelId: 'synthetic-book-free' },
    { profileKey: 'free-variant', modelId: 'synthetic-book-free-alt' },
    { profileKey: 'free-evil', modelId: 'synthetic-book-free-evil' },
    { profileKey: 'free-invalid', modelId: 'synthetic-book-free-invalid' },
  ]
  for (const profile of profiles) {
    seedLProfile(simulator, namespace, {
      profileKey: profile.profileKey,
      modelId: profile.modelId,
      purpose: 'book.free',
      capabilities: ['book.free'],
      parameters: {},
    })
    simulator.publish(namespace, profile.profileKey, {})
  }
  const rules = [{ model: 'synthetic-book-free', provider: 2400, compute: 6000 }]
  for (const rule of rules) {
    const created = await permissionApiRequest(
      runtime.api.base,
      `/v1/workbench/workspaces/${workspaceId}/workbenches/cy/usage/pricing-rules`,
      {
        method: 'POST',
        cookie,
        body: {
          taskKind: 'book_free',
          operation: 'book.free',
          model: rule.model,
          terms: [
            {
              unit: 'provider_fee_micros',
              estimateAmount: rule.provider,
              multiplierNumerator: 1,
              multiplierDenominator: 1,
            },
            {
              unit: 'compute_ms',
              estimateAmount: rule.compute,
              multiplierNumerator: 1,
              multiplierDenominator: 1,
            },
          ],
        },
      },
    )
    assert.equal(created.status, 201, created.text)
  }
}
