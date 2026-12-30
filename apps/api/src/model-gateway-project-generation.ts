import { isVideoAdapter } from './mp-005-video-preflight.ts'
import { accessFail, AccessError } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import { modelKeyOf } from './budgeted-call-reconcile.js'
import type { BudgetedCallService } from './budgeted-call.service.js'
import {
  authorizedModelOf,
  modelTrace,
  runBudgetedModelCall,
  uniqueModelProfile,
  type ModelCallContext,
} from './model-gateway-budget.js'
import type { ModelGatewayClient } from './model-gateway.client.js'
import { submitGenerationWithLookup } from './model-gateway-generation.js'
import { imageProof, matchesImage, openImageOrder, orderConflict } from './model-gateway-image-order.js'
import { recoverImageOrder } from './model-gateway-image-recovery.js'
import type { ModelGenerationSubmission, ModelInvocationInput } from './mp-005-contract.js'
import { resolveGenerationInput, type ModelGenerationPlatformInput } from './mp-005-generation.js'
import { preflightGeneration } from './mp-005-generation-preflight.js'
import type { ModelCapabilityView } from './mp-005-views.js'

function imageMode(call: ModelCallContext, parsed: ModelGenerationSubmission) {
  const image =
    call.scope.workbench === 'ic' && parsed.purpose === 'media.generate' && parsed.kind === 'image'
  return { image, pinned: image && parsed.count === 1 && !parsed.workflow && parsed.expectedModel }
}

function generationResolvers(
  store: AssetStore,
  client: ModelGatewayClient,
  call: ModelCallContext,
  parsed: ModelGenerationSubmission,
  trace: string,
) {
  const { purpose, profileKey, idempotencyKey, parameters, expectedModel } = parsed
  let profilesPromise: Promise<ModelCapabilityView[]> | undefined
  const loadProfiles = () => (profilesPromise ??= client.listCapabilities(call.caller, { purpose }, trace))
  const loadProfile = async () => {
    const profile = uniqueModelProfile(await loadProfiles(), { purpose, profileKey })
    if (!profile) {
      return accessFail('MODEL_PROFILE_NOT_FOUND', '模型配置不存在或不唯一', 404, 'model_profile_not_found')
    }
    return profile
  }
  let resolvedInput: Promise<ModelGenerationPlatformInput> | undefined
  const generationInput = () => (resolvedInput ??= resolveGenerationInput(store, call.scope, parsed))
  const resolve = async (): Promise<ModelInvocationInput> => ({
    purpose,
    profileKey,
    idempotencyKey,
    parameters,
    ...(expectedModel && { expectedModel }),
    input: await generationInput(),
  })
  const preflightNewGeneration = async () => {
    const profile = await loadProfile()
    if (parsed.kind === 'video' && !isVideoAdapter(profile.provider)) return
    const mediaTypes = (await generationInput()).generation.references.map(
      (reference) => reference.sample.mediaType,
    )
    const outcome = preflightGeneration(profile, parsed, mediaTypes)
    if (!outcome.ok) {
      const { status, code, message } = outcome.failure
      accessFail(code, message, status, code.toLowerCase())
    }
  }
  return {
    resolve,
    resolveModel: async () => authorizedModelOf(await loadProfile()),
    ...(parsed.kind === 'video' || parsed.kind === 'workflow'
      ? { beforeNewReservation: preflightNewGeneration }
      : {}),
  }
}

export async function submitProjectGeneration(
  store: AssetStore,
  budgeted: BudgetedCallService,
  client: ModelGatewayClient,
  call: ModelCallContext,
  parsed: ModelGenerationSubmission,
) {
  const { purpose, profileKey, idempotencyKey } = parsed
  const { image, pinned } = imageMode(call, parsed)
  const binding = image ? await store.imageOrder(modelKeyOf({ scope: call.scope, idempotencyKey })) : null
  const trace = modelTrace()
  const { resolve, ...reservation } = generationResolvers(store, client, call, parsed, trace)
  if (binding) {
    if (!pinned) orderConflict()
    const request = { ...(await resolve()), expectedModel: pinned }
    if (binding.requestDigest !== imageProof(call, request).requestDigest) orderConflict()
    if (binding.ready) {
      const invocation = await recoverImageOrder(store, budgeted, client, call, request)
      return { replayed: true, invocation }
    }
  }
  try {
    return await runBudgetedModelCall({
      budgeted,
      context: call,
      purpose,
      profileKey,
      idempotencyKey,
      ...reservation,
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
