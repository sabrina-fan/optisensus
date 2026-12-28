import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { base, probes, run, runAsync } from './contracts.mts'

import { patternViolations } from './patterns.mts'
import { policyViolations, type SourceModule as Module } from './policy.mts'
type Graph = Record<string, string[]>

export async function checkImports(
  files: string[],
  report: string,
  allowed: string[] = JSON.parse(readFileSync(base + '/allowed.json', 'utf8')),
) {
  // JSON 模式即使有违规也可能退出 0。由独立进程直接写报告，随后独立校验。
  await runAsync('depcruise', ['-c', `${base}/boundary.cjs`, '-T', 'json', '-f', report, ...files])
  const graph = JSON.parse(readFileSync(report, 'utf8')) as {
    modules: Module[]
    summary: { error: number; violations: { rule: { name: string } }[] }
  }
  const scanned = new Set(graph.modules.map((m) => m.source))
  const missing = files.filter((p) => !scanned.has(p))
  assert(files.length && !missing.length, `依赖扫描不完整 ${missing.join(', ')}`)
  const extra = [
    ...policyViolations(graph.modules, allowed),
    ...files.flatMap((file) => patternViolations(file, readFileSync(file, 'utf8'))),
  ]
  if (extra.length) {
    graph.summary.violations.push(...extra)
    graph.summary.error += extra.length
    writeFileSync(report, JSON.stringify(graph, null, 2))
  }
  const rules = new Set(graph.summary.violations.map((v) => v.rule.name))
  const issue = rules.has('no-snapshot-import') ? '检测到参考源码导入' : '依赖边界违规'
  assert.equal(rules.size, 0, `${issue} ${[...rules].join(', ')}，详见 ${report}`)
  return graph.modules
}

// Keep build products, runtimes, vendors and embedded example projects out of
// the reference map. Only retain local import edges, never source contents.
export function referenceGraph() {
  const canvas = 'references/InfiniteCanvas/upstream/web'
  const roots = [`${canvas}/src`, 'references/CY-Studio/app', 'references/即梦自动生成工作台/app']
  const files = run('git', ['ls-files', '-z', '--', ...roots]).split('\0')
  // 保留其他模块指向探针的边，静态索引也不读取探针正文。
  const excluded = Object.values(probes).map((probe) => probe.path)
  for (const path of excluded) assert(files.includes(path), '缺少参考模块 ' + path)
  const python = files.filter((path) => path.endsWith('.py'))
  const graph: Graph = JSON.parse(
    run('python3', ['-IBS', '-X', 'utf8', `${base}/python-imports.py`, ...excluded], JSON.stringify(python)),
  )
  for (const root of roots) {
    const scripts = files.filter((p) => p.startsWith(root + '/') && /\.[mc]?[jt]sx?$/.test(p))
    if (!scripts.length) continue
    const options = root.startsWith(canvas) ? ['--ts-config', `${canvas}/tsconfig.json`] : []
    const { modules } = JSON.parse(
      run('depcruise', [
        '--no-config',
        '--ts-pre-compilation-deps',
        ...options,
        '-T',
        'json',
        '-I',
        `^${root}/`,
        '-X',
        ['node_modules', ...excluded.map((path) => '^' + path.replaceAll('.', '\\.') + '$')].join('|'),
        ...scripts.filter((path) => !excluded.includes(path)),
      ]),
    ) as { modules: Module[] }
    const local = new Set(scripts)
    for (const module of modules) {
      if (local.has(module.source) && !excluded.includes(module.source)) {
        graph[module.source] = [
          ...new Set(module.dependencies.map((d) => d.resolved).filter((d) => local.has(d))),
        ].sort()
      }
    }
    assert(
      scripts.every((p) => graph[p] || excluded.includes(p)),
      `依赖图未覆盖 ${scripts.filter((p) => !graph[p]).join(', ')}`,
    )
  }
  const entries = Object.entries(graph)
  const importers = Object.fromEntries(
    Object.entries(probes).map(([id, probe]) => {
      const callers = entries.filter(([, deps]) => deps.includes(probe.path)).map(([file]) => file)
      return [id, callers.sort()]
    }),
  )
  console.log(
    `原版应用区静态依赖图，${entries.length} 个模块，${entries.reduce((n, [, deps]) => n + deps.length, 0)} 条本地引用。`,
  )
  return { graph, importers }
}
