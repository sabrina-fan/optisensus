import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { contractFiles, contractNames, contractObject, readContract } from './contract-files.mts'

function checkSpeechConstraint(
  definition: Record<string, unknown>,
  field: 'model' | 'synthesis',
  version: string,
  message: string,
) {
  assert.deepEqual(definition.if, { properties: { [field]: { required: ['expectedModel'] } } }, message)
  assert.deepEqual(definition.then, { properties: { contractVersion: { const: version } } }, message)
  const fallback = field === 'model' ? undefined : { properties: { contractVersion: { const: '0.5.0' } } }
  assert.deepEqual(definition.else, fallback, message)
}

function versionField(definition: Record<string, unknown>, message: string) {
  const required = definition.required
  assert(Array.isArray(required) && required.includes('contractVersion'), message)
  return contractObject(definition.properties, message).contractVersion
}

const pair = process.argv[2] === '--pair'
const [explicit, ...extra] = process.argv.slice(pair ? 3 : 2)
const runtime = process.env.OPTISENSUS_RUNTIME_ROOT ?? '../tc-agent-runtime'
if (explicit === undefined) assert(runtime.trim(), 'OPTISENSUS_RUNTIME_ROOT 不能为空')
const directory = explicit ?? resolve(runtime, 'platform')
assert.equal(extra.length, 0, '请只传一个中台 platform 目录')
for (const name of contractNames) {
  const { path, provider, pin, requestVersionSchemas, responseVersionSchemas, previousVersions } =
    contractFiles(directory, name)
  for (const file of [path, provider]) {
    const bytes = readFileSync(file)
    const { info, schemas } = readContract(bytes.toString())
    assert.equal(info.version, pin.version, `契约版本不匹配 ${file}`)
    for (const schema of requestVersionSchemas) {
      const message = `${schema} 请求版本与契约不匹配 ${file}`
      const definition = contractObject(schemas[schema], message)
      const expected = previousVersions.length
        ? { enum: [pin.version, ...previousVersions] }
        : { type: 'string', const: pin.version }
      assert.deepEqual(versionField(definition, message), expected, message)
      if (name === 'mp-006' && schema === 'SpeechSynthesisSubmitRequest')
        checkSpeechConstraint(definition, 'model', pin.version, message)
    }
    for (const schema of responseVersionSchemas) {
      const message = `${schema} 响应版本与契约不匹配 ${file}`
      const definition = contractObject(schemas[schema], message)
      assert(Object.hasOwn(contractObject(definition.properties, message), 'contractVersion'), message)
    }
    for (const schema of Object.keys(schemas)) {
      const message = `${schema} 响应版本与契约不匹配 ${file}`
      const definition = contractObject(schemas[schema], message)
      if (requestVersionSchemas.includes(schema) || !definition.properties) continue
      if (!Object.hasOwn(contractObject(definition.properties, message), 'contractVersion')) continue
      const version = versionField(definition, message)
      if (name === 'mp-006' && schema === 'SpeechSynthesisResponse') {
        assert.deepEqual(version, { enum: [pin.version, '0.5.0'] }, message)
        checkSpeechConstraint(definition, 'synthesis', pin.version, message)
      } else {
        const responseVersion = name === 'mp-006' ? '0.5.0' : pin.version
        assert.deepEqual(version, { const: responseVersion }, message)
      }
    }
    assert.equal(createHash('sha256').update(bytes).digest('hex'), pin.sha256, `契约内容变化 ${file}`)
  }
  console.log(`${name.toUpperCase()} 两仓契约一致，版本 ${pin.version}，SHA-256 ${pin.sha256}`)
}

if (pair) {
  const { checkIndex } = await import('./defect-index.mts')
  checkIndex(directory)
  console.log('两仓缺陷索引通过', directory)
}
