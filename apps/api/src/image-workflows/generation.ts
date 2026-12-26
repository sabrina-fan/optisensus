import { AccessError, accessFail } from '../access-policy.js'
import { createPlatformAssets } from '../model-gateway-budget.js'
import { registerGeneratedArtifacts } from '../model-gateway-generation.js'
import { parseGenerationBody as parseRequest } from '../mp-005-contract.js'
import { parseGenerationOutput, resolveGenerationInput } from '../mp-005-generation.js'
import { canonicalJson, sha256Hex } from '../mp-003-contract.js'
import type { ModelInvocationView } from '../mp-005-views.js'
import { imageWorkflowModelRoute } from './access.js'
import { modelContext, verifyReceipt, type WorkflowModels } from './model.js'
import {
  isFinalItem,
  parseGenerationBody,
  submissionBody,
  type ImageWorkflowRuntime,
  type ImageWorkflowGenerationBody,
} from './runtime.js'
import type { ImageWorkflowItemRecord, ImageWorkflowRunRecord } from './store-records.js'

export function verifyGeneration(
  run: ImageWorkflowRunRecord,
  item: ImageWorkflowItemRecord,
  invocation: ModelInvocationView,
) {
  const pin = run.config.expectedModel
  if (!pin) return
  verifyReceipt(invocation, 'media.generate', run.config.profileKey, pin)
  if (
    invocation.parameters.prompt !== item.parameters.prompt ||
    (item.invocationId && item.invocationId !== invocation.invocationId)
  )
    accessFail(
      'PLATFORM_RESPONSE_INVALID',
      '工作流回执与已提交的提示词或调用号不符',
      502,
      'workflow_input_mismatch',
    )
}

async function finish(
  deps: WorkflowModels,
  runtime: ImageWorkflowRuntime,
  run: ImageWorkflowRunRecord,
  item: ImageWorkflowItemRecord,
  invocation: ModelInvocationView,
): Promise<ImageWorkflowGenerationBody> {
  verifyGeneration(run, item, invocation)
  if (invocation.status !== 'succeeded') return { invocation, generation: null, registered: [] }
  const generation = parseGenerationOutput(invocation.output, {
    kind: run.config.kind,
    count: run.config.count ?? 1,
  })
  if (!generation) accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常', 502, 'invalid_generation')
  const registered = await registerGeneratedArtifacts(
    await deps.assets.store(),
    createPlatformAssets(deps.identity),
    { ownerNamespace: runtime.scope.ownerNamespace, actorId: runtime.userId },
    runtime.scope,
    generation,
  )
  return { invocation, generation, registered }
}

export async function generateItem(
  deps: WorkflowModels,
  runtime: ImageWorkflowRuntime,
  run: ImageWorkflowRunRecord,
  item: ImageWorkflowItemRecord,
) {
  const body = submissionBody(run, item)
  const expectedModel = run.config.expectedModel
  if (!expectedModel)
    return parseGenerationBody(
      await deps.models.generateProjectArtifacts(imageWorkflowModelRoute(runtime), body),
    )
  const parsed = parseRequest(body)
  if (!parsed) accessFail('INVALID_INPUT', '图片工作流请求不合法', 400, 'invalid_generation')
  const input = await resolveGenerationInput(await deps.assets.store(), runtime.scope, parsed)
  const { client, caller, trace } = modelContext(deps.gateway, runtime)
  const { purpose, profileKey, idempotencyKey, parameters } = parsed
  const { invocation } = await client.submitInvocation(
    caller,
    { purpose, profileKey, idempotencyKey, parameters, input, expectedModel },
    trace,
  )
  if (invocation.inputDigest !== sha256Hex(canonicalJson(input)))
    accessFail('PLATFORM_RESPONSE_INVALID', '工作流回执与已提交的输入不符', 502, 'workflow_input_mismatch')
  return finish(deps, runtime, run, item, invocation)
}

export async function collectItem(
  deps: WorkflowModels,
  runtime: ImageWorkflowRuntime,
  run: ImageWorkflowRunRecord,
  item: ImageWorkflowItemRecord,
  id: string,
) {
  if (run.config.expectedModel) {
    const { client, caller, trace } = modelContext(deps.gateway, runtime)
    const invocation = await client.getInvocation(caller, id, trace)
    return finish(deps, runtime, run, { ...item, invocationId: id }, invocation)
  }
  const result = await deps.models.collectGeneratedArtifacts(imageWorkflowModelRoute(runtime), id, {
    kind: run.config.kind,
    count: String(run.config.count ?? 1),
  })
  return parseGenerationBody(result)
}

export async function cancelRemote(
  deps: WorkflowModels,
  runtime: ImageWorkflowRuntime,
  run: ImageWorkflowRunRecord,
  item: ImageWorkflowItemRecord,
  id: string,
): Promise<ImageWorkflowGenerationBody> {
  const { client, caller, trace } = modelContext(deps.gateway, runtime)
  try {
    const invocation = await client.cancelInvocation(caller, id, trace)
    verifyGeneration(run, { ...item, invocationId: id }, invocation)
    return invocation.status === 'succeeded'
      ? await collectItem(deps, runtime, run, item, id)
      : { invocation, generation: null, registered: [] }
  } catch (error) {
    if (!(error instanceof AccessError) || error.code !== 'MODEL_INVOCATION_NOT_CANCELLABLE') throw error
    const body = await collectItem(deps, runtime, run, item, id)
    if (!isFinalItem(body.invocation.status)) throw error
    return body
  }
}
