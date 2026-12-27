import { AccessError } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import { modelKeyOf } from './budgeted-call-reconcile.js'
import type { BudgetedCallService } from './budgeted-call.service.js'
import { modelTrace, runBudgetedModelCall, type ModelCallContext } from './model-gateway-budget.js'
import type { ModelGatewayClient } from './model-gateway.client.js'
import { submitGenerationWithLookup } from './model-gateway-generation.js'
import { imageProof, matchesImage, openImageOrder, orderConflict } from './model-gateway-image-order.js'
import { recoverImageOrder } from './model-gateway-image-recovery.js'
import type { ModelGenerationSubmission, ModelInvocationInput } from './mp-005-contract.js'
import { resolveGenerationInput } from './mp-005-generation.js'

function imageMode(call: ModelCallContext, parsed: ModelGenerationSubmission) {
  const image =
    call.scope.workbench === 'ic' && parsed.purpose === 'media.generate' && parsed.kind === 'image'
  return { image, pinned: image && parsed.count === 1 && !parsed.workflow && parsed.expectedModel }
}

export async function submitProjectGeneration(
  store: AssetStore,
  budgeted: BudgetedCallService,
  client: ModelGatewayClient,
  call: ModelCallContext,
  parsed: ModelGenerationSubmission,
) {
  const { purpose, profileKey, idempotencyKey, parameters, expectedModel } = parsed
  const { image, pinned } = imageMode(call, parsed)
  const binding = image ? await store.imageOrder(modelKeyOf({ scope: call.scope, idempotencyKey })) : null
  const resolve = async (): Promise<ModelInvocationInput> => ({
    purpose,
    profileKey,
    idempotencyKey,
    parameters,
    ...(expectedModel && { expectedModel }),
    input: await resolveGenerationInput(store, call.scope, parsed),
  })
  if (binding) {
    if (!pinned) orderConflict()
    const request = { ...(await resolve()), expectedModel: pinned }
    if (binding.requestDigest !== imageProof(call, request).requestDigest) orderConflict()
    if (binding.ready) {
      const invocation = await recoverImageOrder(store, budgeted, client, call, request)
      return { replayed: true, invocation }
    }
  }
  const trace = modelTrace()
  try {
    return await runBudgetedModelCall({
      budgeted,
      context: call,
      purpose,
      profileKey,
      idempotencyKey,
      openClient: () => client,
      trace,
      async execute(gateway, traceId, { handle, bind }) {
        const request = await resolve()
        if (!pinned) return submitGenerationWithLookup(gateway, call.caller, request, traceId)
        // 升级前已绑定的预留只能沿原有预算凭证查回。
        if (!binding && handle.reservations.some((r) => r.metadata?.modelRequestDigest)) {
          const invocation = await recoverImageOrder(store, budgeted, client, call, {
            ...request,
            expectedModel: pinned,
          })
          return { replayed: true, invocation }
        }
        const proof = await openImageOrder(store, client, call, request, {
          metered: handle.active,
          bind,
          trace: traceId,
        })
        const result = await submitGenerationWithLookup(gateway, call.caller, request, traceId)
        if (!matchesImage({ ...request, expectedModel: pinned }, result.invocation)) orderConflict()
        if (!(await store.confirmImageOrder(proof, result.invocation.invocationId))) orderConflict()
        return result
      },
    })
  } catch (error) {
    if (error instanceof AccessError && error.code === 'IMAGE_ORDER_EXISTS') orderConflict()
    throw error
  }
}
