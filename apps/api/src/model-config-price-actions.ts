import type { AccessResult } from './access-policy.js'
import type { ModelConfigAdminKit, PlatformAdminAuth } from './model-config-admin-kit.js'
import { parseProfileKeyParam } from './mp-005-contract.js'
import { parseEstimate } from './model-config-prices.js'
export async function prices(
  kit: ModelConfigAdminKit,
  auth: PlatformAdminAuth,
  query: Record<string, unknown>,
): Promise<AccessResult> {
  const action = 'models.prices.list'
  const started = Date.now()
  const ctx = await kit.requirePlatformAdmin(auth, undefined, action)
  const key = kit.requireInput(
    Object.keys(query).length === 1 ? parseProfileKeyParam(query.profileKey) : undefined,
    ctx,
    action,
  )
  const history = await kit.mutate(ctx, action, key, () =>
    kit.client().prices(kit.callerOf(ctx), key, kit.trace()),
  )
  kit.success(
    ctx,
    action,
    {
      profileKey: key,
      version: history.profileVersion,
      resultSummary: { count: history.prices.length },
      durationMs: Date.now() - started,
    },
    key,
  )
  return { status: 200, body: { status: 'ok', ...history } }
}

export async function publishEstimate(
  kit: ModelConfigAdminKit,
  auth: PlatformAdminAuth,
  body: unknown,
): Promise<AccessResult> {
  const action = 'models.prices.publish'
  const started = Date.now()
  const ctx = await kit.requirePlatformAdmin(auth, undefined, action)
  const input = kit.requireInput(parseEstimate(body), ctx, action)
  const {
    profileKey,
    priceVersion,
    modelId,
    expectedProfileVersion,
    enabled,
    priceSource,
    resolution,
    inputType,
    effectiveAt,
  } = input
  await kit.mutate(ctx, action, profileKey, () =>
    kit.client().publishEstimate(kit.callerOf(ctx), input, kit.trace()),
  )
  kit.success(
    ctx,
    action,
    {
      profileKey,
      modelId,
      version: expectedProfileVersion,
      digestInput: input,
      resultSummary: { priceVersion, enabled, priceSource, resolution, inputType, effectiveAt },
      durationMs: Date.now() - started,
    },
    profileKey,
  )
  return { status: 200, body: { status: 'ok', priceVersion } }
}
