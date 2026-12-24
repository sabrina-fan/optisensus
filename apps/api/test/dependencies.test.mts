import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const apiDir = resolve(root, 'apps/api')
const webDir = resolve(root, 'apps/web')
const forbiddenPackages = ['@mastra/nestjs', '@nestjs/platform-express', 'express']
const kinds = /\.(?:[cm]?[jt]sx?)$/u

type Manifest = {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

function manifestOf(directory: string): Manifest {
  return JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as Manifest
}

function manifestEntries(): [string, string][] {
  const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const
  return [apiDir, webDir].flatMap((directory) => {
    const manifest = manifestOf(directory)
    return sections.flatMap((section) => Object.entries(manifest[section] ?? {}))
  })
}

function sourceFiles(directory: string): string[] {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return kinds.test(entry.name) ? [path] : []
  })
}

function packageName(specifier: string) {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!
}

function forbiddenSpecifier(specifier: string) {
  const name = packageName(specifier)
  return (
    forbiddenPackages.includes(name) ||
    name.startsWith('@tongchong/') ||
    specifier.split('/').includes('tc-agent-runtime')
  )
}

function outsideRepo(file: string, specifier: string) {
  if (specifier.startsWith('.')) {
    const target = resolve(dirname(file), specifier)
    return target !== root && !target.startsWith(root + sep)
  }
  return specifier.startsWith('/') || specifier.startsWith('file:')
}

function importSpecifiers(source: string): string[] {
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gu,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
    /\bcreateRequire\s*\([^)]*\)\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
  ]
  return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1]!))
}

function violations(file: string, source: string) {
  return importSpecifiers(source).filter(
    (specifier) => forbiddenSpecifier(specifier) || outsideRepo(file, specifier),
  )
}

test('业务 API 使用 NestJS + Fastify，依赖清单不含 Express 适配器或跨仓包', () => {
  const dependencies = Object.keys(manifestOf(apiDir).dependencies ?? {})
  assert.ok(dependencies.includes('@nestjs/core'))
  assert.ok(dependencies.includes('@nestjs/common'))
  assert.ok(dependencies.includes('@nestjs/platform-fastify'))
  assert.ok(dependencies.includes('fastify'))
  for (const forbidden of forbiddenPackages) {
    assert.ok(!dependencies.includes(forbidden), forbidden)
  }
  for (const [name, version] of manifestEntries()) {
    assert.ok(!forbiddenSpecifier(name), name)
    assert.ok(!version.includes('tc-agent-runtime'), `${name}: ${version}`)
    assert.ok(!version.includes('@tongchong/'), `${name}: ${version}`)
  }
})

test('业务源码与 API 构建产物不导入 Express 或引用仓外路径', () => {
  const scanRoots = [join(apiDir, 'src'), join(apiDir, 'dist'), join(webDir, 'app'), join(webDir, 'scripts')]
  for (const directory of scanRoots) {
    for (const file of sourceFiles(directory)) {
      const found = violations(file, readFileSync(file, 'utf8'))
      assert.deepEqual(found, [], relative(root, file))
    }
  }
})

test('边界扫描识别副作用导入、require、动态导入与跨仓相对路径', () => {
  const fixture = resolve(root, 'apps/api/src/example.ts')
  const rejected = [
    "import 'express'",
    "const loader = require('express')",
    "import x from '../../../../tc-agent-runtime/platform/api/src/main.js'",
    'import x from "@tongchong/shared"',
    "const load = () => import('../../../../other-repo/file.js')",
  ]
  for (const source of rejected) {
    assert.equal(violations(fixture, source).length, 1, source)
  }
  const allowed = [
    "import { readFileSync } from 'node:fs'",
    "import { startPlatformStub } from '../../../tools/dev/base-001-platform.mts'",
  ]
  for (const source of allowed) {
    assert.deepEqual(violations(fixture, source), [], source)
  }
})
