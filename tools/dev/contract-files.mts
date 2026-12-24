import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

export function contractFiles(directory: string, name: 'mp-003' | 'mp-003-v2') {
  assert(directory.trim(), '中台目录不能为空')
  const path = 'contracts/' + name + '/openapi.json'
  const provider = resolve(directory, path)
  // stat 跟随链接，同时防止通过不同名称的硬链接自比对。
  const local = statSync(path, { bigint: true })
  const remote = statSync(provider, { bigint: true })
  assert(local.dev !== remote.dev || local.ino !== remote.ino, '中台契约不能与消费端为同一文件')
  const pin = JSON.parse(readFileSync('contracts/' + name + '/pin.json', 'utf8'))
  return { path, provider, pin }
}
