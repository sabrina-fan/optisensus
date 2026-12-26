import type { IdentityService } from '../identity.service.js'
import { accessFail } from '../access-policy.js'
import type { AssetDatabaseService } from '../asset-database.service.js'
import { modelTrace } from '../model-gateway-budget.js'
import type { ModelGatewayService } from '../model-gateway.service.js'
import { canonicalJson, sha256Hex } from '../mp-003-contract.js'
import { parseInvocationBody, type ModelInvocationInput } from '../mp-005-contract.js'
import type { ModelInvocationView } from '../mp-005-views.js'
import { parseVisionBody, resolveVisionInput } from '../mp-005-vision.js'
import type { PlatformGatewayService } from '../platform-gateway.service.js'
import type { ImageWorkflowRuntime } from './runtime.js'
import { fail } from './shared.js'

export type WorkflowModels = {
  gateway: PlatformGatewayService
  models: ModelGatewayService
  assets: AssetDatabaseService
  identity: IdentityService
}

export type ModelPin = NonNullable<ModelInvocationInput['expectedModel']>

export function modelContext(gateway: PlatformGatewayService, runtime: ImageWorkflowRuntime) {
  const client = gateway.forModel({ ...runtime.scope, workbench: 'ic' }, runtime.userId)
  const caller = { ownerNamespace: runtime.scope.ownerNamespace, actorId: runtime.userId }
  return { client, caller, trace: modelTrace() }
}

export function verifyReceipt(
  invocation: Pick<ModelInvocationView, 'purpose' | 'profileKey' | 'modelId' | 'configVersion'>,
  purpose: string,
  profileKey: string,
  pin: ModelPin,
) {
  if (
    invocation.purpose !== purpose ||
    invocation.profileKey !== profileKey ||
    invocation.modelId !== pin.modelId ||
    invocation.configVersion !== pin.configVersion
  ) {
    accessFail(
      'PLATFORM_RESPONSE_INVALID',
      '工作流调用回执与锁定模型版本不一致',
      502,
      'workflow_model_mismatch',
    )
  }
}

export async function submitDraft(
  deps: WorkflowModels,
  runtime: ImageWorkflowRuntime,
  request: unknown,
  references: readonly unknown[],
) {
  const parsed = parseInvocationBody(request)
  if (!parsed) fail('INVALID_IMAGE_WORKFLOW_INPUT', '模型请求不合法')
  const { client, caller, trace } = modelContext(deps.gateway, runtime)
  const profiles = await client.listCapabilities(caller, { purpose: parsed.purpose }, trace)
  const profile = profiles.find((p) => p.profileKey === parsed.profileKey)
  if (!profile) fail('IMAGE_WORKFLOW_CONFIG_INVALID', '文本模型配置不存在')
  const expectedModel = { modelId: profile.modelId, configVersion: profile.configVersion }
  const input = references.length
    ? await resolveVisionInput(
        await deps.assets.store(),
        runtime.scope,
        parseVisionBody({ ...parsed, references }),
      )
    : parsed.input
  const { invocation } = await client.submitInvocation(caller, { ...parsed, input, expectedModel }, trace)
  verifyReceipt(invocation, parsed.purpose, parsed.profileKey, expectedModel)
  if (invocation.inputDigest !== sha256Hex(canonicalJson(input)))
    fail('IMAGE_WORKFLOW_IDEMPOTENCY_CONFLICT', '工作流草稿回执与输入不一致')
  return invocation
}
