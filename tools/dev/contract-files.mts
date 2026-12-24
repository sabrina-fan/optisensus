import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

function localRoot(name: 'mp-003' | 'mp-003-v2'): string {
  const cwdRoot = process.cwd()
  return existsSync(resolve(cwdRoot, 'contracts', name, 'openapi.json')) ? cwdRoot : repoRoot
}

export function contractFiles(directory: string, name: 'mp-003' | 'mp-003-v2') {
  assert(directory.trim(), '中台目录不能为空')
  const root = localRoot(name)
  const path = resolve(root, 'contracts', name, 'openapi.json')
  const provider = resolve(directory, 'contracts/' + name + '/openapi.json')
  // stat 跟随链接，同时防止通过不同名称的硬链接自比对。
  const local = statSync(path, { bigint: true })
  const remote = statSync(provider, { bigint: true })
  assert(local.dev !== remote.dev || local.ino !== remote.ino, '中台契约不能与消费端为同一文件')
  const pin = JSON.parse(readFileSync(resolve(root, 'contracts', name, 'pin.json'), 'utf8'))
  return { path, provider, pin }
}
