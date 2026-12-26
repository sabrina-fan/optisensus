import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { contractFiles, contractNames } from './contract-files.mts'

const [directory = '../tc-agent-runtime/platform', ...extra] = process.argv.slice(2)
assert.equal(extra.length, 0, '请只传一个中台 platform 目录')
for (const name of contractNames) {
  const { path, provider, pin, requestVersionSchemas, previousVersion } = contractFiles(directory, name)
  for (const file of [path, provider]) {
    const bytes = readFileSync(file)
    const doc = JSON.parse(bytes.toString())
    assert.equal(doc.info.version, pin.version, `契约版本不匹配 ${file}`)
    const schemas = doc.components.schemas
    for (const schema of requestVersionSchemas) {
      const message = `${schema} 请求版本与契约不匹配 ${file}`
      const definition = schemas[schema]
      assert(definition?.required?.includes('contractVersion'), message)
      const expected = previousVersion
        ? { enum: [pin.version, previousVersion] }
        : { type: 'string', const: pin.version }
      assert.deepEqual(definition.properties.contractVersion, expected, message)
    }
    for (const name of Object.keys(schemas)) {
      const definition = schemas[name]
      if (requestVersionSchemas.includes(name) || !definition.properties?.contractVersion) continue
      const message = `${name} 响应版本与契约不匹配 ${file}`
      assert(definition.required?.includes('contractVersion'), message)
      assert.deepEqual(definition.properties.contractVersion, { const: pin.version }, message)
    }
    assert.equal(createHash('sha256').update(bytes).digest('hex'), pin.sha256, `契约内容变化 ${file}`)
  }
  console.log(`${name.toUpperCase()} 两仓契约一致，版本 ${pin.version}，SHA-256 ${pin.sha256}`)
}
