import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const workflowsDir = join(root, 'apps/api/src/workflows')
const adapterDirs = ['ic', 'cy', 'jm'] as const

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return entry.name.endsWith('.ts') ? [path] : []
  })
}

function posix(path: string): string {
  return path.split(sep).join('/')
}

function importSpecifiers(source: string): string[] {
  const found: string[] = []
  const pattern = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/gu
  for (const match of source.matchAll(pattern)) found.push(match[1]!)
  return found
}

function rel(file: string): string {
  return posix(relative(workflowsDir, file))
}

function resolvedImports(file: string): string[] {
  return importSpecifiers(readFileSync(file, 'utf8'))
    .filter((specifier) => specifier.startsWith('.'))
    .map((specifier) => posix(relative(workflowsDir, resolve(dirname(file), specifier))))
}

function assertAdapterIsolation(name: string, resolved: string[]): void {
  const ownDir = name.split('/').slice(0, 2).join('/') + '/'
  for (const target of resolved) {
    assert.ok(
      target === 'adapters/contract.ts' || target === 'types.ts' || target.startsWith(ownDir),
      `${name} 不得导入其他工作台或共享实现: ${target}`,
    )
  }
  assert.ok(!resolved.includes('adapters/registry.ts'), `${name} 不得导入组合根`)
  for (const other of adapterDirs) {
    if (ownDir === `adapters/${other}/`) continue
    assert.ok(!resolved.some((target) => target.startsWith(`adapters/${other}/`)))
  }
}

function assertConsumerIsolation(name: string, resolved: string[]): void {
  for (const target of resolved) {
    assert.ok(
      !/^adapters\/(ic|cy|jm)\//u.test(target),
      `${name} 只能通过组合根访问工作台编排，不得直接导入 ${target}`,
    )
  }
}

function assertFileImports(file: string, registry: string): void {
  const name = rel(file)
  const resolved = resolvedImports(file)
  const isAdapter = adapterDirs.some((dir) => name.startsWith(`adapters/${dir}/`))
  if (isAdapter) assertAdapterIsolation(name, resolved)
  else if (file !== registry) assertConsumerIsolation(name, resolved)
}

test('工作台适配器只依赖契约、互不导入，组合根集中登记', () => {
  const files = sourceFiles(workflowsDir)
  assert.ok(files.length >= 10)
  const registry = join(workflowsDir, 'adapters/registry.ts')
  const registryImports = importSpecifiers(readFileSync(registry, 'utf8'))
  assert.ok(registryImports.includes('./ic/canvas.ts'))
  assert.ok(registryImports.includes('./cy/editing.ts'))
  assert.ok(registryImports.includes('./jm/segments.ts'))
  for (const file of files) assertFileImports(file, registry)
})
