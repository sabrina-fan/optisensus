import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { verifyCompilerVersion, run, reportCommandFailure } from '../migration/contracts.mts'
import { lintChanges } from './changed-lint.mts'
import { checkPreviewTools } from './preview-tools.mts'
import { compareBaseline } from './baseline.mts'
import { checkOwnership } from './ownership.mts'
import { checkImports } from '../migration/inventory.mts'

const [mode, ...selected] = import.meta.main ? process.argv.slice(2) : ['check']
const staged = mode === 'staged'
const root = process.cwd()
const code = /\.[mc]?[jt]sx?$/
const snapshot = /^references(?:\/|$)/i
const list = (args: string[]) => run('git', args).split('\0').filter(Boolean)
const gitFiles = list([
  'ls-files',
  '-z',
  '--cached',
  ...(staged ? [] : ['--others', '--exclude-standard', '--exclude=/references/']),
  '--',
  '.',
  ':!references',
]).filter((p) => !snapshot.test(p))
const sources = gitFiles.filter((p) => (code.test(p) || /\.pyi?$/.test(p)) && (staged || existsSync(p)))
const files = sources.filter((p) => code.test(p))
const python = sources.filter((p) => !code.test(p))
const envDir = resolve(root, '.venv')
function execute(executable: string, args: string[], timeout = 30000) {
  return new Promise<void>((resolve, reject) => {
    const compact =
      args.includes('--no-cache') || args.includes('--check') || args.includes('tools/dev/python_quality.py')
    const child = spawn(executable, args, {
      timeout,
      stdio: ['ignore', compact ? 'pipe' : 'inherit', 'inherit'],
    })
    let output = ''
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk
    })
    child.once('error', reject)
    child.once('close', (code, signal) => {
      if (output && (code !== 0 || (args.includes('tools/dev/python_quality.py') && output.trim() !== '[]')))
        process.stdout.write(output)
      if (code === 0) resolve()
      else reject(new Error(`${executable} ${args[0]} 检查失败 (${signal ?? code})`))
    })
  })
}

async function pythonTool(name: 'ruff' | 'ty' | 'lint-imports', args: string[]) {
  const exe = resolve(envDir, process.platform === 'win32' ? 'Scripts/' + name + '.exe' : 'bin/' + name)
  assert(existsSync(exe), '缺少 Python 检查工具，请运行 pnpm python:sync')
  await execute(exe, args)
}

async function ruff(args: string[], paths: string[]) {
  if (!paths.length) return
  await pythonTool('ruff', [...args, '--quiet', '--config', 'ruff.toml', ...paths])
}

function tool(name: 'oxfmt' | 'oxlint', args: string[]) {
  return execute(process.execPath, [resolve(root, 'node_modules', name, 'bin', name), ...args])
}

async function inspectDependencies() {
  const graph = await checkImports(files, '.cache/imports.json')
  if (!staged) return graph
  let base: string
  try {
    base = run('git', ['rev-parse', '--verify', 'HEAD']).trim()
  } catch {
    console.log('无 HEAD 基准，已全量检查依赖边界')
    return graph
  }
  const diff = compareBaseline(base, files, graph, root)
  console.log('暂存区文件依赖新增', diff.added.length, '移除', diff.removed.length)
  for (const g of diff.directories?.growth ?? []) console.warn('出向依赖增长', g.name, g.before, '→', g.after)
  return graph
}

async function fixSelected() {
  assert(
    selected.length > 0 && selected.every((f) => sources.includes(f)),
    '请明确指定仓库内的 JS / TS / Python 源文件，例如 pnpm fix tools/dev/quality.mts',
  )
  const chosen = selected.filter((f) => code.test(f)).map((f) => './' + f)
  if (chosen.length) {
    await tool('oxlint', ['--type-aware', '--fix', ...chosen])
    await tool('oxfmt', ['--write', ...chosen])
  }
  const chosenPython = selected.filter((f) => !code.test(f)).map((f) => './' + f)
  await ruff(['check', '--fix-only', '--no-unsafe-fixes'], chosenPython)
  await ruff(['format'], chosenPython)
}

async function check() {
  assert(files.length > 0, '没有可检查的源码')
  checkPreviewTools()
  const paths = files.map((f) => './' + f)
  const pyPaths = python.map((f) => './' + f)
  for (const path of sources) assert.equal(realpathSync(path), resolve(path), `源码路径不能包含链接 ${path}`)
  if (mode === 'fix') await fixSelected()
  mkdirSync('.cache', { recursive: true })
  checkOwnership(
    gitFiles.filter((f) => /\.(?:[mc]?[jt]sx?|pyi?|sql|prisma)$/.test(f) && (staged || existsSync(f))),
  )
  const tsc = resolve(root, 'node_modules/typescript/bin/tsc')
  console.log('Python · Ruff + ty + Import Linter | JS/TS · Oxlint --type-aware + Oxfmt + TS 7')
  // 等待全部只读检查结束后再清理暂存区快照，避免失败时其他进程仍在读文件。
  const [compiler, graph, ...results] = await Promise.allSettled([
    promisify(execFile)(process.execPath, [tsc, '--version'], { timeout: 30000 }).then(({ stdout }) =>
      verifyCompilerVersion(stdout),
    ),
    inspectDependencies(),
    ruff(['check', '--no-fix', '--output-format', 'concise'], pyPaths),
    ruff(['format', '--check'], pyPaths),
    pythonTool('ty', ['check', '--quiet', '--python', envDir, ...pyPaths]),
    pythonTool('lint-imports', ['--no-cache']),
    execute(resolve(envDir, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'), [
      '-I',
      'tools/dev/python_quality.py',
      ...pyPaths,
    ]),
    tool('oxlint', ['--type-aware', '--deny-warnings', '--format', 'agent', ...paths]),
    lintChanges(root, staged, files),
    tool('oxfmt', ['--check', ...paths]),
    execute(
      process.execPath,
      [
        tsc,
        '--noEmit',
        '-p',
        'tsconfig.json',
        '--incremental',
        '--tsBuildInfoFile',
        '.cache/typecheck.tsbuildinfo',
      ],
      60000,
    ),
  ])
  if (compiler.status === 'rejected') throw compiler.reason
  if (graph.status === 'rejected') throw graph.reason
  for (const result of results) if (result.status === 'rejected') throw result.reason
  console.log(
    `${staged ? '暂存区' : '工作区'}检查通过，JS/TS ${files.length} 个，Python ${python.length} 个，TS ${compiler.value}。`,
  )
  return graph.value
}

async function stagedCheck() {
  const changed = list(['diff', '--cached', '--name-only', '--no-renames', '-z'])
  assert(!changed.some((p) => snapshot.test(p)), '参考快照发生变化，请先独立核对来源')
  run('git', ['diff', '--cached', '--check'])
  if (!changed.length) return
  // 仅跳过已知的说明文件。重命名按删除和新增处理，不能隐藏源码删除。
  const docsOnly = changed.every((p) =>
    /^(?:(?:docs|\.scratch)\/.+\.md|(?:AGENTS|README)\.md|docs\/Optisensus\.html)$/.test(p),
  )
  // 用索引构造临时目录，避免未暂存的修复掩盖提交中的错误。
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'index-'))
  try {
    run('git', ['checkout-index', '-z', '--stdin', `--prefix=${dir}${sep}`], gitFiles.join('\0') + '\0')
    // pnpm 按包安装依赖，索引快照也要保留各包的解析位置。
    for (const file of gitFiles) {
      if (!/(^|\/)package\.json$/.test(file)) continue
      const modules = resolve(root, dirname(file), 'node_modules')
      if (existsSync(modules)) symlinkSync(modules, resolve(dir, dirname(file), 'node_modules'), 'junction')
    }
    process.chdir(dir)
    if (
      !docsOnly ||
      changed.some((path) => path.endsWith('/QA-PARITY.md') || path.endsWith('/three-way-parity.md'))
    ) {
      await execute(process.execPath, [
        resolve(root, 'node_modules/vitest/vitest.mjs'),
        'run',
        'tools/dev/defect-index.test.mts',
        'tools/dev/release-evidence.test.mts',
      ])
    }
    console.log(run('python3', ['-B', 'docs/check.py']).trim())
    if (!docsOnly) await check()
  } finally {
    process.chdir(root)
    rmSync(dir, { recursive: true, force: true })
  }
}

function protectEnvironment() {
  assert(!gitFiles.some((p) => /(^|\/)\.env(\.|$)/i.test(p)), '请将 .env 文件保留在本机，移出 Git 跟踪范围')
}
export async function workspace() {
  protectEnvironment()
  const { fingerprint, certify } = await import('../migration/validated.mts')
  const inputs = fingerprint()
  const graph = await check()
  certify(inputs)
  return graph
}
if (import.meta.main)
  try {
    assert(mode === 'check' || mode === 'fix' || staged)
    protectEnvironment()
    if (staged) await stagedCheck()
    else await check()
  } catch (error) {
    reportCommandFailure(error)
  }
