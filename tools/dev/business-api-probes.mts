import type { Page } from '@playwright/test'
import { probeRuntime, type RequestEvidence } from './business-api-probe-runtime.mts'
import { probeStateRuntime } from './business-api-probe-state.mts'
import { probeChecks } from './business-api-probe-validation.mts'
import { probeScenarios } from './business-api-probe-scenarios.mts'

export function matches(row: RequestEvidence, request: RequestEvidence) {
  if (row.client !== request.client || row.method !== request.method) return false
  const pattern = row.path
    .replace('{grantUrl}?', '{grantUrl}&')
    .split(/(\{[\w.-]+\})/u)
    .map((part) =>
      part.startsWith('{') && part !== '{grantUrl}'
        ? '[^/?&#]+'
        : part.replace(/[.*+?^$\x7b\x7d()|[\]\\]/gu, '\\$&'),
    )
    .join('')
  return new RegExp('^' + pattern + '$', 'u').test(request.path.replace('{grantUrl}?', '{grantUrl}&'))
}

export function compareRequests(rows: RequestEvidence[], trace: RequestEvidence[]) {
  const probed = new Set(trace.map((r) => r.client))
  const describe = (r: RequestEvidence) => [r.client, r.method, r.path].join(' ')
  return [
    ...trace.filter((t) => !rows.some((r) => matches(r, t))).map((t) => '未登记实测请求 ' + describe(t)),
    ...rows
      .filter((r) => probed.has(r.client) && !trace.some((t) => matches(r, t)))
      .map((r) => '与实测请求不符 ' + describe(r)),
  ]
}

// 固定合成参数，不执行清单指定的任意方法。只核验出站请求，不把模拟回执当作业务成功。
export async function probeRequests(page: Page): Promise<RequestEvidence[]> {
  const source = [...probeStateRuntime, ...probeRuntime, ...probeChecks, ...probeScenarios]
    .map((fn) => fn.toString())
    .join('\n')
  const expression = `(async () => {
${source}
return await executeProbe()
})()`
  return page.evaluate(expression) as Promise<RequestEvidence[]>
}
