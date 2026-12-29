import type { Adapter, AdapterContext, AdapterResult } from './adapter-types.ts'
import { fileOutcomes, preservedResult, rejectedResult, safeErrorCode } from './adapter-util.ts'
import { createIcSqliteAdapter } from './ic-adapter.ts'
import { createIcPersonalAdapter } from './ic-personal-adapter.ts'
import type { IcSourcePolicy } from './ic-source-identity.ts'

async function attempt(context: AdapterContext, adapter: Adapter, failure: string): Promise<AdapterResult> {
  try {
    return await adapter(context)
  } catch (error) {
    return rejectedResult({
      unit: context.unit,
      reasonCodes: [failure, safeErrorCode(error), 'ORIGINAL_RETAINED'],
    })
  }
}

// 画布工厂在导入异常时返回保留结果，另附 ORIGINAL_RETAINED。
function projectFailed(result: AdapterResult) {
  return result.status === 'rejected' || result.reasonCodes.includes('ORIGINAL_RETAINED')
}

function combine(context: AdapterContext, projects: AdapterResult, personal: AdapterResult): AdapterResult {
  // SQLite 的完整清点已经包含 user_configs。个人分支只读取配置行，不能再累加或覆盖完整清点。
  const metrics = { ...personal.metrics, ...projects.metrics }
  const reasonCodes = [...new Set([...projects.reasonCodes, ...personal.reasonCodes])]
  const failed =
    projectFailed(projects) || personal.status === 'rejected' || !personal.metrics.ic_owner_mapped
  const status = failed ? 'rejected' : 'raw_preserved'
  return {
    status,
    metrics,
    targets: [...projects.targets, ...personal.targets],
    mappings: [...projects.mappings, ...personal.mappings],
    fileOutcomes: fileOutcomes(context.unit, status, reasonCodes),
    missingReferenceDigests: [
      ...new Set([...projects.missingReferenceDigests, ...personal.missingReferenceDigests]),
    ].sort(),
    unmappedFields: [...new Set([...projects.unmappedFields, ...personal.unmappedFields])].sort(),
    reasonCodes,
    originalPreserved: true,
  }
}

export function createIcSourceAdapters(
  store: Parameters<typeof createIcPersonalAdapter>[0],
  policy: IcSourcePolicy,
): Record<'ic-sqlite' | 'ic-personal-zip', Adapter> {
  const projects = createIcSqliteAdapter(policy)
  const personal = createIcPersonalAdapter(store, policy)
  return {
    'ic-personal-zip': personal,
    async 'ic-sqlite'(context) {
      if (!policy) return preservedResult({ unit: context.unit, reasonCodes: ['IC_OWNER_MAPPING_REQUIRED'] })
      const result = await attempt(context, projects, 'IC_SQLITE_IMPORT_FAILED')
      // 来源选择被拒时整份保留，不在另一路重新尝试同一授权。
      if (!result.metrics.ic_owner_mapped && !projectFailed(result)) return result
      const assets = await attempt(context, personal, 'IC_PERSONAL_IMPORT_FAILED')
      return combine(context, result, assets)
    },
  }
}
