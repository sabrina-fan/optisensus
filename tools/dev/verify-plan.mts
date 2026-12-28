import { catalog } from '../migration/contracts.mts'
import assert from 'node:assert/strict'

export const commands = {
  full: '默认工程检查，含新版迁移对照与 Chromium 验收，不回放原版，允许缺新版。同步 Python 环境，可能下载依赖',
  behavior:
    '按编号验证新版行为，构建数据库与 API，使用本地临时数据库。原版对照仅在单项授权后另跑 migration:gate',
  risks:
    '权限矩阵、状态机、取帧精度和回执回归，数据库并发另跑 pnpm test:risks:db，双仓本地压力另跑 pnpm test:risks:load',
  quick: '只读检查工作区代码与边界，使用工具缓存',
  affected: '按工作区变更回归，范围不明跑 full。查看具体范围用 pnpm affected --plan',
  feature: '<编号> 生成该编号的新版迁移对照；不回放原版，严格门禁另用 migration:gate',
  workspace: '<IC|CY|JM|SH|PL|MP> 生成该前缀的新版迁移对照；不回放原版，含待定项',
  architecture:
    '[--deep|--matrix|--diff|--fitness|--erosion|--hotspots] 生成架构报告，deep 与 fitness 另跑架构测试',
  formal: '性质测试、TLC、Lean、Z3，写入本机报告',
  security: '联网审计 Node 与 Python 依赖',
  performance: '预热并串行测量各检查，含多次 full',
  database: '启动本机临时 Docker 容器验证数据库和队列，可能拉取镜像',
  contract: '只读核对相邻中台仓 MP-003 契约',
  doctor: '检查开发环境与浏览器',
  coverage: '读取功能地图和最近一次完整迁移证据，标记过期结果',
  drift: '[运行ID] 检查指定或最近一次迁移证据与当前代码、测试、文档、技能是否一致',
  evidence: '[运行ID] 查看本机存档，省略列出最近 20 次',
  replay: '<运行ID> 在当前工作树重新执行原命令并对比结果',
  list: '列出命令与副作用',
}
const scripts: Record<string, string> = {
  behavior: 'test:behavior',
  risks: 'test:risks',
  quick: 'check',
  affected: 'affected',
  feature: 'migration:verify',
  workspace: 'migration:verify',
  architecture: 'architecture',
  formal: 'formal',
  security: 'audit:all',
  performance: 'perf',
  database: 'test:containers',
  contract: 'contract:compare',
  doctor: 'doctor',
}
export const codes = {
  passed: 0,
  failed: 1,
  usage: 2,
  environment: 3,
  dependency: 4,
  blocked: 5,
  timeout: 6,
  stale: 7,
  busy: 8,
}
export const help = {
  usage:
    'pnpm verify [命令] [参数] [--dry-run] [--json] [--verbose]，预演只读计划，不运行检查或写入证据。执行记录见 .cache/verify/。机器调用用 pnpm --silent verify 命令 --json',
  commands,
  codes,
}
export function plan(args: string[]) {
  const positional = args.filter((a) => !['--dry-run', '--json', '--verbose'].includes(a))
  const [key = 'full', value = '', ...extra] = positional
  const name = key === '--help' || key === '-h' ? 'list' : key
  assert(Object.hasOwn(commands, name) && !extra.length, '未知命令或多余参数，见 pnpm verify --help')
  const selection = select(name, value)
  const argv =
    name === 'architecture' && value
      ? ['tools/dev/architecture.mts', value]
      : name === 'full'
        ? ['tools/dev/tasks.mts', 'verify']
        : scripts[name]
          ? ['--run', scripts[name]]
          : []
  return { name, value, selection, argv, effect: commands[name as keyof typeof commands] }
}
function select(name: string, value: string) {
  if (name === 'architecture' && value) {
    assert(/^--(matrix|deep|diff|fitness|erosion|hotspots)$/.test(value), '未知架构选项')
    return []
  }
  if (name === 'replay' || (['evidence', 'drift'].includes(name) && value)) {
    assert(/^[a-f0-9]{32}$/.test(value), '运行 ID 无效')
    return []
  }
  if (name !== 'feature' && name !== 'workspace') {
    assert(!value, '此命令不接受参数')
    return []
  }
  const ids = catalog()
    .map((t) => t.id)
    .filter((id) => (name === 'feature' ? id === value : id.split('-')[0] === value))
  assert(ids.length, '未登记的编号或工作台')
  return ids
}
export type Plan = ReturnType<typeof plan>
