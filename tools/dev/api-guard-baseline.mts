import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'

// ENG-API-INTEGRATION 原始四域核查提交。禁止从当前分支、环境变量或报告缓存选取对照。
export const baseline = 'b52e2b2e916b6e1be9987d35561108369cc54822'

export function withOriginal<T>(inspect: (root: string) => T): T {
  mkdirSync('.cache', { recursive: true })
  const root = mkdtempSync(resolve('.cache/api-guard-'))
  const archive = join(root, 'original.tar')
  try {
    execFileSync(
      'git',
      [
        '--no-replace-objects',
        'archive',
        '--format=tar',
        '--output=' + archive,
        baseline,
        '--',
        'apps/web',
        'apps/api',
        'tools/dev',
        'packages',
        'docs/Optisensus.md',
        'tsconfig.json',
        'package.json',
      ],
      { timeout: 30000, env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } },
    )
    execFileSync('tar', ['-xf', archive, '-C', root], { timeout: 30000 })
    for (const dir of ['apps/web', 'apps/api']) {
      const modules = join(dir, 'node_modules')
      symlinkSync(resolve(modules), join(root, modules), 'junction')
    }
    return inspect(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

export function freshReport(root: string) {
  const output = join(root, '.cache/business-api')
  const reports = ['coverage.json', 'evidence.json'].map((name) => join(output, name))
  for (const file of reports) rmSync(file, { force: true })
  execFileSync(process.execPath, ['tools/dev/business-api.mts'], {
    cwd: root,
    timeout: 240000,
    stdio: 'inherit',
  })
  for (const file of reports) assert(existsSync(file), '缺少本次报告 ' + file)
  return output
}
