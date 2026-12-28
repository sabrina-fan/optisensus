import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { referenceGraph } from './inventory.mts'
import { run, output } from './contracts.mts'

// 调用前已由 inventory 核对快照树与本机修改。仅复用静态引用索引，不缓存授权和回放结果。
const digest = (text: string) => createHash('sha256').update(text).digest('hex')
export function cachedReferences(tree: string) {
  const hash = createHash('sha256').update(
    JSON.stringify([tree, process.version, process.platform, process.arch, run('python3', ['--version'])]),
  )
  for (const f of [
    'pnpm-lock.yaml',
    'package.json',
    'tools/migration/python-imports.py',
    'tools/migration/inventory.mts',
    'tools/migration/contracts.mts',
    'tools/migration/reference-cache.mts',
  ])
    hash.update(readFileSync(f))
  const key = hash.digest('hex')
  const path = output + '/reference-map.json'
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8')) as { key: string; digest: string; data: string }
    if (saved.key === key && digest(saved.data) === saved.digest) {
      const result = JSON.parse(saved.data) as ReturnType<typeof referenceGraph>
      console.log('已复用快照静态索引', Object.keys(result.graph).length, '个模块')
      return result
    }
  } catch {
    /* 缺失或损坏时重新解析。 */
  }
  const result = referenceGraph()
  const data = JSON.stringify(result)
  const tmp = path + '.' + randomUUID()
  writeFileSync(tmp, JSON.stringify({ key, data, digest: digest(data) }))
  renameSync(tmp, path)
  return result
}
