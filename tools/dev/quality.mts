import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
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
const files = gitFiles.filter((p) => code.test(p) && (staged || existsSync(p)))

function tool(name: 'oxfmt' | 'oxlint', args: string[]) {
  execFileSync(process.execPath, [resolve(root, 'node_modules', name, 'bin', name), ...args], {
    timeout: 30000,
    stdio: 'inherit',
  })
}

function check() {
  assert(files.length > 0, '没有可检查的源码')
  const paths = files.map((f) => './' + f)
  for (const path of files) assert.equal(realpathSync(path), resolve(path), `源码路径不能包含链接 ${path}`)
  if (mode === 'fix') {
    assert(
      selected.length > 0 && selected.every((f) => files.includes(f)),
      '请明确指定仓库内的 JS / TS 源文件，例如 pnpm fix tools/dev/quality.mts',
    )
    const chosen = selected.map((f) => './' + f)
    tool('oxlint', ['--fix', ...chosen])
    tool('oxfmt', ['--write', ...chosen])
  }
  tool('oxlint', ['--deny-warnings', ...paths])
  tool('oxfmt', ['--check', ...paths])
  mkdirSync('.cache', { recursive: true })
  checkImports(files, '.cache/imports.json')
  const version = checkCompiler()
  run(
    'tsc',
    ['--noEmit', '-p', 'tsconfig.json', '--incremental', '--tsBuildInfoFile', '.cache/typecheck.tsbuildinfo'],
    '',
    60000,
  )
  console.log(`${staged ? '暂存区' : '工作区'}检查通过，${files.length} 个文件，TS ${version}。`)
}

function stagedCheck() {
  const changed = list(['diff', '--cached', '--name-only', '--no-renames', '-z'])
  assert(!changed.some((p) => snapshot.test(p)), '参考快照发生变化，请先独立核对来源')
  run('git', ['diff', '--cached', '--check'])
  if (!changed.length) return
  // 用索引构造临时目录，避免未暂存的修复掩盖提交中的错误。
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'index-'))
  try {
    run('git', ['checkout-index', '-z', '--stdin', `--prefix=${dir}${sep}`], gitFiles.join('\0') + '\0')
    symlinkSync(resolve(root, 'node_modules'), resolve(dir, 'node_modules'), 'junction')
    process.chdir(dir)
    check()
  } finally {
    process.chdir(root)
    rmSync(dir, { recursive: true, force: true })
  }
}

try {
  assert(mode === 'check' || mode === 'fix' || staged)
  assert(!gitFiles.some((p) => /(^|\/)\.env(\.|$)/i.test(p)), '请将 .env 文件保留在本机，移出 Git 跟踪范围')
  if (staged) stagedCheck()
  else check()
} catch (error) {
  if (error && typeof error === 'object' && 'stdout' in error && error.stdout) console.error(error.stdout)
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
