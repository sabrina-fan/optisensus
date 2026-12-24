import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { base, run } from './contracts.mts'

const [from, to, ...files] = process.argv.slice(2)
assert(from && to && from !== to && files.length, 'pnpm migration:preview 旧模块 新模块 文件...')
assert(!/(^|[\\/])references([\\/]|$)/i.test(to), '禁止导入参考实现')
const owned = new Set(
  run('git', [
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude=/references/',
    '--exclude-standard',
    '--',
    '.',
    ':!references',
  ]).split('\0'),
)
const dir = mkdtempSync(join(tmpdir(), 'optisensus-imports-'))
try {
  const languages = new Set<string>()
  for (const file of files) {
    assert(owned.has(file) && /\.(tsx?|[mc]ts)$/.test(file), `仅支持仓库自有 TS 文件 ${file}`)
    assert.equal(realpathSync(file), resolve(file), '不处理符号链接')
    for (const tree of ['a', 'b']) {
      const dest = join(dir, tree, file)
      mkdirSync(dirname(dest), { recursive: true })
      copyFileSync(file, dest)
    }
    languages.add(file.endsWith('.tsx') ? 'tsx' : 'typescript')
  }
  for (const language of languages) {
    run('codemod', [
      '--disable-analytics',
      'jssg',
      'run',
      `${base}/imports.ts`,
      '--language',
      language,
      '--param',
      `from=${from}`,
      '--param',
      `to=${to}`,
      '--target',
      join(dir, 'b'),
      '--allow-dirty',
      '--no-interactive',
    ])
  }
  const diff = spawnSync('git', ['diff', '--no-index', '--no-prefix', '--no-color', 'a', 'b'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 10000,
    maxBuffer: 16 * 1024 * 1024,
  })
  if (diff.error) throw diff.error
  if (diff.status === 1) {
    run('git', ['apply', '--check', '-'], diff.stdout)
    process.stdout.write(diff.stdout)
  } else {
    assert.equal(diff.status, 0, diff.stderr)
    console.error('没有匹配的模块引用。')
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
