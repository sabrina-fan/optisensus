import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

const [directory = '../tc-agent-runtime/platform', ...extra] = process.argv.slice(2)
assert(directory.trim(), '中台目录不能为空')
assert.equal(extra.length, 0, '请只传一个中台 platform 目录')
for (const name of ['mp-003', 'mp-003-v2']) {
  const path = 'contracts/' + name + '/openapi.json'
  const provider = resolve(directory, path)
  // stat 跟随链接，同时防止通过不同名称的硬链接自比对。
  const local = statSync(path, { bigint: true })
  const remote = statSync(provider, { bigint: true })
  assert(local.dev !== remote.dev || local.ino !== remote.ino, '中台契约不能与消费端为同一文件')
  const pin = JSON.parse(readFileSync('contracts/' + name + '/pin.json', 'utf8'))
  for (const file of [path, provider]) {
    const bytes = readFileSync(file)
    const doc = JSON.parse(bytes.toString())
    assert.equal(doc.info.version, pin.version, `契约版本不匹配 ${file}`)
    for (const name of ['FrameRequest', 'Lookup']) {
      const version = doc.components.schemas[name].properties.contractVersion.const
      assert.equal(version, pin.version, `${name} 请求版本与契约不匹配 ${file}`)
    }
    assert.equal(createHash('sha256').update(bytes).digest('hex'), pin.sha256, `契约内容变化 ${file}`)
  }
  console.log(`MP-003 两仓契约一致，版本 ${pin.version}，SHA-256 ${pin.sha256}`)
}
