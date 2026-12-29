'use server'
import { parseCnyInput } from '../../../lib/cny.ts'
import { pricesPath } from '../../../lib/model-settings-prices.ts'
import { request } from '../roles/access.ts'

export async function saveEstimate(data: FormData) {
  function text(key: string) {
    const raw = data.get(key)
    return typeof raw === 'string' ? raw.trim() : ''
  }
  function count(key: string) {
    const raw = text(key)
    return /^\d+$/u.test(raw) ? Number(raw) : null
  }
  const enabled = text('enabled')
  if (enabled !== 'true' && enabled !== 'false')
    return { ok: false, kind: 'invalid' as const, message: '启停状态无效。' }
  const result = await request(pricesPath, {
    profileKey: text('profileKey'),
    modelId: text('modelId'),
    expectedProfileVersion: count('profileVersion'),
    resolution: text('resolution'),
    inputType: text('inputType'),
    unit: text('unit'),
    perUnits: count('perUnits'),
    estimateUnits: count('estimateUnits'),
    minimumUnits: count('minimumUnits'),
    estimateBasis: text('estimateBasis'),
    unitPriceCny: parseCnyInput(text('amount')),
    limitCny: parseCnyInput(text('limit')),
    priceVersion: text('priceVersion'),
    effectiveAt: text('effectiveAt'),
    enabled: enabled === 'true',
  })
  if (result?.ok && result.data?.priceVersion === text('priceVersion'))
    return { ok: true, kind: 'saved' as const, message: '已保存价格版本 ' + text('priceVersion') }
  return failure(result?.status)
}
function failure(status: number | undefined) {
  if (status === 409)
    return {
      ok: false,
      kind: 'conflict' as const,
      message: '版本、生效时间、档案或账户上限冲突，请重新查询后核对。',
    }
  if (status === 400)
    return {
      ok: false,
      kind: 'invalid' as const,
      message: '请检查规格、版本、金额、单位和生效时间。',
    }
  if (status === 401)
    return { ok: false, kind: 'unauthenticated' as const, message: '请重新登录并确认平台管理权限。' }
  if (status === 403)
    return { ok: false, kind: 'forbidden' as const, message: '请重新登录并确认平台管理权限。' }
  return {
    ok: false,
    kind: 'uncertain' as const,
    message: '未能确认保存结果。请先查询版本，再决定是否重试。',
  }
}
