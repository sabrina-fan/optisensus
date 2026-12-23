import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { checkCompiler, run } from '../migration/contracts.mts'
import { checkImports } from '../migration/inventory.mts'

const [mode, ...selected] = process.argv.slice(2)
const staged = mode === 'staged'
const root = process.cwd()
const code = /\.[mc]?[jt]sx?$/
const snapshot = /^references(?:\/|$)/i
const list = (args: string[]) => run('git', args).split('\0').filter(Boolean)
const gitFiles = list([
  'ls-files',
  '-z',
  '--cached',
  ...(staged ? [] : ['--others', '--exclude-standard']),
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
    const child = spawn(executable, args, { timeout, stdio: 'inherit' })
    child.once('error', reject)
    child.once('close', (code, signal) => {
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
  await pythonTool('ruff', [...args, '--config', 'ruff.toml', ...paths])
}

function tool(name: 'oxfmt' | 'oxlint', args: string[]) {
  return execute(process.execPath, [resolve(root, 'node_modules', name, 'bin', name), ...args])
}

async function check() {
  assert(files.length > 0, '没有可检查的源码')
  const paths = files.map((f) => './' + f)
  const pyPaths = python.map((f) => './' + f)
  for (const path of sources) assert.equal(realpathSync(path), resolve(path), `源码路径不能包含链接 ${path}`)
  if (mode === 'fix') {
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
  mkdirSync('.cache', { recursive: true })
  const version = checkCompiler()
  console.log('Python · Ruff + ty + Import Linter | JS/TS · Oxlint --type-aware + Oxfmt + TS 7')
  // 等待全部只读检查结束后再清理暂存区快照，避免失败时其他进程仍在读文件。
  const results = await Promise.allSettled([
    ruff(['check', '--no-fix'], pyPaths),
    ruff(['format', '--check'], pyPaths),
    pythonTool('ty', ['check', '--python', envDir, ...pyPaths]),
    pythonTool('lint-imports', ['--no-cache']),
    tool('oxlint', ['--type-aware', '--deny-warnings', ...paths]),
    tool('oxfmt', ['--check', ...paths]),
    execute(
      process.execPath,
      [
        resolve(root, 'node_modules/typescript/bin/tsc'),
        '--noEmit',
        '-p',
        'tsconfig.json',
        '--incremental',
        '--tsBuildInfoFile',
        '.cache/typecheck.tsbuildinfo',
      ],
      60000,
    ),
    Promise.resolve().then(() => checkImports(files, '.cache/imports.json')),
  ])
  for (const result of results) if (result.status === 'rejected') throw result.reason
  console.log(
    `${staged ? '暂存区' : '工作区'}检查通过，JS/TS ${files.length} 个，Python ${python.length} 个，TS ${version}。`,
  )
}

async function stagedCheck() {
  const changed = list(['diff', '--cached', '--name-only', '--no-renames', '-z'])
  assert(!changed.some((p) => snapshot.test(p)), '参考快照发生变化，请先独立核对来源')
  run('git', ['diff', '--cached', '--check'])
  if (!changed.length) return
  // 仅跳过已知的说明文件。重命名按删除和新增处理，不能隐藏源码删除。
  if (
    changed.every((p) =>
      /^(?:(?:docs|\.scratch)\/.+\.md|(?:AGENTS|README)\.md|docs\/Optisensus\.html)$/.test(p),
    )
  ) {
    console.log('仅文档变更，暂存区保护与空白检查通过。')
    return
  }
  // 用索引构造临时目录，避免未暂存的修复掩盖提交中的错误。
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'index-'))
  try {
    run('git', ['checkout-index', '-z', '--stdin', `--prefix=${dir}${sep}`], gitFiles.join('\0') + '\0')
    symlinkSync(resolve(root, 'node_modules'), resolve(dir, 'node_modules'), 'junction')
    process.chdir(dir)
    await check()
  } finally {
    process.chdir(root)
    rmSync(dir, { recursive: true, force: true })
  }
}

try {
  assert(mode === 'check' || mode === 'fix' || staged)
  assert(!gitFiles.some((p) => /(^|\/)\.env(\.|$)/i.test(p)), '请将 .env 文件保留在本机，移出 Git 跟踪范围')
  if (staged) await stagedCheck()
  else await check()
} catch (error) {
  if (error && typeof error === 'object' && 'stdout' in error && error.stdout) console.error(error.stdout)
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
