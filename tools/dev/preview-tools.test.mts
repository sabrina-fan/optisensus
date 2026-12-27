import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { checkPreviewTools } from './preview-tools.mts'

const preview = 'docs/prototypes/redesign'

type Issue = {
  file: string
  files: { name: string }[]
  devDependencies: { name: string }[]
  unlisted: { name: string }[]
}

function analyze(cwd: string) {
  const result = spawnSync(
    process.execPath,
    [resolve('node_modules/knip/bin/knip.js'), '--workspace', preview, '--reporter', 'json'],
    { cwd, encoding: 'utf8', timeout: 15000 },
  )
  expect(result.status, result.stderr).toBe(1)
  return (JSON.parse(result.stdout) as { issues: Issue[] }).issues
}

test('原型按 HTML 实际引用和手工命令追踪，孤立脚本及未声明依赖不能漏检', () => {
  mkdirSync('.cache', { recursive: true })
  const cwd = mkdtempSync(resolve('.cache/preview-knip-'))
  try {
    const dir = join(cwd, preview)
    mkdirSync(join(dir, 'scripts'), { recursive: true })
    copyFileSync('knip.json', join(cwd, 'knip.json'))
    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({ private: true, name: 'fixture', devDependencies: { vite: '8.4.5' } }),
    )
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        name: 'preview',
        private: true,
        devDependencies: { '@playwright/test': '1.66.1', 'unused-preview-tool': '1.0.0' },
        scripts: { 'smoke:pages': 'node scripts/smoke-pages.mjs' },
      }),
    )
    mkdirSync(join(dir, 'tests'))
    writeFileSync(
      join(dir, 'playwright.config.ts'),
      "import {defineConfig} from '@playwright/test'; export default defineConfig({ testDir: './tests' })",
    )
    writeFileSync(join(dir, 'tests/example.spec.ts'), "import './helper.ts'")
    writeFileSync(join(dir, 'tests/helper.ts'), "import 'missing-test-tool'")
    for (const page of ['index', 'ic', 'cy', 'jm', 'workspace']) {
      writeFileSync(join(dir, page + '.html'), '<script src="scripts/' + page + '.js"></script>')
      writeFileSync(join(dir, 'scripts', page + '.js'), 'void 0')
    }
    writeFileSync(join(dir, 'scripts/smoke-pages.mjs'), "import 'missing-preview-tool'")
    writeFileSync(join(dir, 'scripts/orphan.js'), 'void 0')
    writeFileSync(join(dir, 'scripts/orphan.mjs'), 'void 0')
    const issues = analyze(cwd)
    expect(issues.flatMap((i) => i.files.map((f) => f.name)).sort()).toEqual([
      preview + '/scripts/orphan.js',
      preview + '/scripts/orphan.mjs',
    ])
    const manifest = issues.find((i) => i.file === preview + '/package.json')
    expect(manifest?.devDependencies.map((d) => d.name)).toEqual(['unused-preview-tool'])
    const helper = issues.find((i) => i.file === preview + '/tests/helper.ts')
    expect(helper?.unlisted.map((d) => d.name)).toEqual(['missing-test-tool'])
    const smoke = issues.find((i) => i.file === preview + '/scripts/smoke-pages.mjs')
    expect(smoke?.unlisted.map((d) => d.name)).toEqual(['missing-preview-tool'])
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20000)

test('原型依赖应从独立安装目录按版本检查，缺失时提示准备命令', () => {
  mkdirSync('.cache', { recursive: true })
  const cwd = mkdtempSync(resolve('.cache/preview-install-'))
  try {
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ devDependencies: { typescript: '7.0.2' } }))
    expect(() => checkPreviewTools(cwd)).toThrow(/typescript.*pnpm preview:install/u)
    const dir = join(cwd, 'node_modules/typescript')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'package.json')
    writeFileSync(file, JSON.stringify({ version: '7.0.1' }))
    expect(() => checkPreviewTools(cwd)).toThrow(/typescript.*pnpm preview:install/u)
    writeFileSync(file, JSON.stringify({ version: '7.0.2' }))
    expect(() => checkPreviewTools(cwd)).not.toThrow()
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
