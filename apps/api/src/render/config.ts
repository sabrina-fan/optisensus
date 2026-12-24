import { renderFail } from './errors.ts'
import { parseRenderApprovals, type RenderApprovals } from './license.ts'

type EnvRecord = Readonly<Record<string, string | undefined>>

export function renderApprovalsFromEnv(env: EnvRecord = process.env): RenderApprovals {
  return parseRenderApprovals(env.OPTISENSUS_RENDER_APPROVALS)
}

export function renderInputRootFromEnv(env: EnvRecord = process.env): string {
  const root = env.OPTISENSUS_RENDER_INPUT_ROOT
  if (root === undefined || root.trim().length === 0) {
    renderFail(
      'RENDER_SANDBOX_UNAVAILABLE',
      '渲染输入目录未配置，渲染沙箱不可用',
      'CONFIG:OPTISENSUS_RENDER_INPUT_ROOT',
    )
  }
  return root
}
