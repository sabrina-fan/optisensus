import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { run } from '../migration/contracts.mts'
import { diffLines } from './metrics.mts'

type Finding = {
  filename: string
  code: string
  message: string
  labels: { span: { line: number; column: number } }[]
}

function changes(root: string, staged: boolean, files: string[]) {
  // 暂存检查在索引快照中运行，差异必须从原仓库读取。
  const git = (...args: string[]) => run('git', ['-C', root, ...args])
  const ref = staged
    ? 'HEAD'
    : process.env.CI_MERGE_REQUEST_DIFF_BASE_SHA || process.env.CI_COMMIT_BEFORE_SHA || 'HEAD'
  const base = /^(HEAD|[a-f0-9]{7,64})$/i.test(ref) && !/^0+$/.test(ref) ? ref : 'HEAD'
  try {
    git('rev-parse', '--verify', base + '^{commit}')
  } catch {
    console.warn('缺少 Git 差异基准，改为检查全部源码')
    return { lines: new Map<string, Set<number>>(), added: new Set(files) }
  }
  const paths = ['--', '*.ts', '*.tsx', '*.mts', '*.cts', '*.js', '*.jsx', ':!references']
  const lines = diffLines(
    git(
      'diff',
      ...(staged ? ['--cached'] : []),
      base,
      '--raw',
      '-z',
      '--patch',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      '-U0',
      ...paths,
    ),
  )
  const added = new Set(
    staged ? [] : git('ls-files', '--others', '--exclude-standard', '-z', ...paths).split('\0'),
  )
  return { lines, added }
}

function unresolved(issue: Finding) {
  return (
    issue.code.startsWith('typescript(') &&
    /(?:\berror typed value|type error\.|`error` type)/.test(issue.message)
  )
}

function describe(issue: Finding) {
  const { line, column } = issue.labels[0]!.span
  const location = `${issue.filename}:${line}:${column}`
  const message = issue.message.split('\n')[0]
  return `${location} ${issue.code} ${message}`
}

function report(current: Finding[]) {
  const errors = current.filter((d) => d.code.startsWith('typescript(') && !unresolved(d))
  const shown = errors.length ? errors : current
  if (!shown.length) return
  const details = shown.map(describe).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const title = errors.length ? '类型风险' : '检查提示'
  const summary = [`${title} ${shown.length} 条`, ...details.slice(0, 6)]
  if (errors.length) summary.push('先用 unknown 接收外部数据，校验类型后再使用。')
  if (shown.some(unresolved)) summary.push('类型未解析，检查导入、类型声明和 TS 7 诊断。')
  if (shown.some((d) => d.code.includes('exhaustive-deps'))) summary.push('核对闭包读取的值与依赖列表。')
  if (shown.some((d) => d.code.startsWith('react-perf('))) summary.push('若影响子组件缓存，考虑稳定引用。')
  if (shown.length > 6) summary.push('完整扫描 pnpm exec oxlint -c .oxlint-changed.json --type-aware -f unix')
  console.warn(summary.join('\n'))
  if (errors.length) throw new Error('新增不安全类型操作，请修复后重试')
}

export async function lintChanges(root: string, staged: boolean, files: string[]) {
  const { lines, added } = changes(root, staged, files)
  const selected = files.filter((f) => added.has(f) || lines.get(f)?.size)
  if (!selected.length) return
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    [
      'node_modules/oxlint/bin/oxlint',
      '-c',
      '.oxlint-changed.json',
      '--type-aware',
      '-f',
      'json',
      ...selected.map((f) => './' + f),
    ],
    { timeout: 30000, maxBuffer: 16 * 1024 * 1024 },
  )
  if (stderr.trim()) console.warn(stderr.trim())
  const { diagnostics } = JSON.parse(stdout) as { diagnostics: Finding[] }
  const current = diagnostics.filter(
    (d) => added.has(d.filename) || d.labels.some((l) => lines.get(d.filename)?.has(l.span.line)),
  )
  report(current)
}
