import assert from 'node:assert/strict'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const kinds = {
  historical: '仅历史回放',
  retained: '保留',
  adjusted: '已调整',
  added: '新增',
} as const

type Case = { scope?: string; name: string; input: unknown; expected: unknown }
type Classification = {
  behavior: string
  kind: keyof typeof kinds
  basis: string
  replay?: true
}
export type Sample = Case & Classification
export type Suites = Record<string, Sample[]>

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function record(value: unknown): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === 'object' && !Array.isArray(value), '行为或样例格式错误')
}

export function checkBehavior(id: string, sample: Classification) {
  assert(nonempty(sample.behavior) && nonempty(sample.basis), id + ' 缺少行为或验收依据')
  assert(Object.hasOwn(kinds, sample.kind), id + ' 未分类行为 ' + sample.behavior)
  assert(sample.kind !== 'historical' || sample.replay, id + ' 历史行为缺少回放')
  assert(!sample.replay || ['retained', 'historical'].includes(sample.kind), id + ' 新规格不得覆盖历史回放')
}

function parseCase(raw: unknown, legacy = false): Case {
  record(raw)
  const allowed = ['name', 'input', 'expected']
  if (legacy) allowed.push('scope')
  assert(
    Object.keys(raw).every((key) => allowed.includes(key)),
    '样例包含未登记字段',
  )
  assert(nonempty(raw.name) && Object.hasOwn(raw, 'input') && Object.hasOwn(raw, 'expected'), '样例不完整')
  const item = { name: raw.name, input: raw.input, expected: raw.expected }
  if (!Object.hasOwn(raw, 'scope')) return item
  assert(nonempty(raw.scope), '无效样例 scope')
  return { ...item, scope: raw.scope }
}

export function scenarioSamples(id: string, data: unknown, required: readonly string[] = []): Sample[] {
  assert(Array.isArray(data) && data.length, id + ' 空行为集')
  const seen = new Set<string>()
  const result: Sample[] = []
  for (const group of data) {
    record(group)
    assert(
      Object.keys(group).every((key) => ['behavior', 'kind', 'basis', 'samples'].includes(key)),
      id + ' 未登记行为字段',
    )
    const { behavior, kind, basis, samples } = group
    assert(nonempty(behavior) && nonempty(basis), id + ' 缺少行为或验收依据')
    assert(kind === 'retained' || kind === 'adjusted' || kind === 'added', id + ' 未分类行为 ' + behavior)
    assert(!seen.has(behavior.trim()), id + ' 重复行为 ' + behavior)
    seen.add(behavior.trim())
    assert(Array.isArray(samples) && samples.length, id + ' 应验行为缺少样例 ' + behavior)
    for (const entry of samples) result.push({ ...parseCase(entry), behavior, kind, basis })
  }
  for (const name of required) assert(seen.has(name), id + ' 应验行为缺少样例 ' + name)
  return result
}

function editorBehavior(input: unknown): Classification {
  record(input)
  const op = input.kind
  assert(nonempty(op), 'JM-015 缺少操作')
  const basis = '.scratch/delivery/issues/JM-015.md'
  if (op.startsWith('draft_'))
    return { kind: 'adjusted', behavior: '草稿冲突与任务隔离', basis: basis + ' 草稿按任务与轮次保存' }
  if (op === 'restart_guard')
    return {
      kind: 'retained',
      behavior: '原任务重制确认',
      basis: 'docs/baseline/original-behavior.md JM-015 重制确认',
    }
  if (op.startsWith('round_'))
    return { kind: 'added', behavior: '历史轮次与受权下载', basis: basis + ' 历史下载授权' }
  if (op.startsWith('copy_'))
    return {
      kind: 'retained',
      behavior: '复制换装',
      basis: 'docs/baseline/original-behavior.md JM-008 与 JM-015 复制换装',
    }
  assert.equal(op, 'edit_export', 'JM-015 操作未分类')
  return { kind: 'adjusted', behavior: '带版本剪辑稿导出', basis: basis + ' 版本历史与敏感字段隔离' }
}

// 旧样例与期望保留原文件，只有已核对的探针接收其对应输入。
function legacyBehavior(id: string, entry: Case): Classification {
  switch (id) {
    case 'IC-006':
      return {
        kind: 'historical',
        behavior: '旧 ComfyUI 工作流解析',
        basis: 'docs/Optisensus.md IC-006，原协议仅留档',
        replay: true,
      }
    case 'CY-011':
      return {
        kind: 'historical',
        behavior: '旧外部对标来源',
        basis: 'docs/Optisensus.md CY-011，旧对标来源暂缓',
        replay: true,
      }
    case 'JM-005':
      return {
        kind: 'retained',
        behavior: '均衡分段',
        basis: 'references/即梦自动生成工作台/app/balanced_segments.py split_script',
        replay: true,
      }
    case 'CY-007': {
      const name =
        entry.scope === 'frame' ? '指定时间取帧' : entry.scope === 'annotation' ? '版本批注' : '结构化改片'
      return { kind: 'adjusted', behavior: name, basis: 'docs/to-do-list.md CY-007 ' + name + ' 验收条件' }
    }
    case 'JM-015':
      return editorBehavior(entry.input)
    default:
      throw new Error(id + ' 旧样例未分类')
  }
}

function readLegacy(root: string): Suites {
  const data: unknown = JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8'))
  record(data)
  const counts: Record<string, number> = { 'IC-006': 5, 'CY-011': 5, 'JM-005': 6, 'CY-007': 11, 'JM-015': 10 }
  assert.deepEqual(Object.keys(data).sort(), Object.keys(counts).sort(), '请为旧样例登记行为依据')
  const suites: Suites = {}
  for (const [id, cases] of Object.entries(data)) {
    assert(Array.isArray(cases) && cases.length === counts[id], id + ' 已登记样例数变化')
    suites[id] = cases.map((raw) => {
      const entry = parseCase(raw, true)
      return { ...entry, ...legacyBehavior(id, entry) }
    })
  }
  return suites
}

function requiredGroups(root: string) {
  const value: unknown = JSON.parse(readFileSync(join(root, 'required.json'), 'utf8'))
  record(value)
  const required = new Map<string, string[]>()
  for (const [id, items] of Object.entries(value)) {
    assert(
      Array.isArray(items) && items.length && items.every(nonempty) && new Set(items).size === items.length,
      id + ' 应验行为登记错误',
    )
    required.set(id, items)
  }
  return required
}

export function readSuites(root = 'tools/migration'): Suites {
  const suites = readLegacy(root)
  const required = requiredGroups(root)
  const dir = join(root, 'scenarios')
  if (existsSync(dir)) {
    assert(lstatSync(dir).isDirectory(), '行为目录无效')
    for (const file of readdirSync(dir, { withFileTypes: true })) {
      if (file.name === '.DS_Store') continue
      const id = file.name.slice(0, -5)
      assert(
        file.isFile() && file.name.endsWith('.json') && required.has(id),
        '未登记的行为样例 ' + file.name,
      )
      const data: unknown = JSON.parse(readFileSync(join(dir, file.name), 'utf8'))
      suites[id] = [...(suites[id] ?? []), ...scenarioSamples(id, data, required.get(id))]
      required.delete(id)
    }
  }
  assert(!required.size, '应验行为缺少样例文件 ' + [...required.keys()].join(' '))
  return suites
}
