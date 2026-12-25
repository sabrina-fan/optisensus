import { businessRequest, listAssets, projectBase } from './business.mts'
import type { DrillState } from './state.mts'
import { errorCodeOfBusiness, recordsOf, stringOf } from './values.mts'

export async function assetStatusOf(state: DrillState, assetId: string): Promise<number> {
  const response = await businessRequest(
    state.biz.baseUrl,
    `${projectBase(state.biz)}/assets/${encodeURIComponent(assetId)}`,
    { cookie: state.biz.cookie },
  )
  return response.status
}

export async function assetAbsent(
  state: DrillState,
  assetId: string,
): Promise<{ readonly ok: boolean; readonly detail: string }> {
  const response = await businessRequest(
    state.biz.baseUrl,
    `${projectBase(state.biz)}/assets/${encodeURIComponent(assetId)}`,
    { cookie: state.biz.cookie },
  )
  const code = errorCodeOfBusiness(response) ?? ''
  const listed = recordsOf((await listAssets(state.biz)).assets)
  const present = listed.some((asset) => stringOf(asset.id) === assetId)
  return {
    ok: response.status === 403 && code === 'ASSET_FORBIDDEN' && !present,
    detail: `status=${response.status} code=${code} listed=${present}`,
  }
}
