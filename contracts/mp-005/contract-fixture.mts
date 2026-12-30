import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'
import { readFileSync } from 'node:fs'

type Body = {
  content: { 'application/json': { schema: object; examples: Record<string, { value: object }> } }
}
type Operation = {
  operationId: string
  parameters?: unknown[]
  requestBody?: Body
  responses: Record<string, Body>
}

export const versions = ['0.8.0', '0.9.0'] as const
export function fixture(version: (typeof versions)[number]) {
  const legacy = version === '0.8.0'
  const directory = legacy ? 'contracts/mp-005' : 'contracts/mp-005-v0.9'
  const prefix = legacy ? '/v1/models' : '/v1/models/v0.9'
  const requests = legacy ? ['0.6.0', '0.7.0', '0.8.0'] : ['0.6.0', '0.7.0', '0.8.0', '0.9.0']
  const file = directory + '/openapi.json'
  const raw = readFileSync(file, 'utf8')
  const doc = JSON.parse(raw) as {
    info: { version: string }
    components: { schemas: Record<string, object> }
    paths: Record<string, Record<string, Operation>>
  }
  const contractId = 'https://contract.local/mp-005/openapi.json'
  const ajv = new Ajv2020({ formats: fullFormats, allErrors: true, strict: false })
  ajv.addSchema({ $id: contractId, components: doc.components })
  let inlineCount = 0

  function compileNamed(name: string) {
    return ajv.compile({ $ref: `${contractId}#/components/schemas/${name}` })
  }

  function compileBody(schema: object) {
    inlineCount += 1
    const id = `https://contract.local/mp-005/inline-${inlineCount}.json`
    ajv.addSchema({ $id: id, components: doc.components, ...schema })
    return ajv.compile({ $ref: id })
  }

  const invocationExample = doc.paths[prefix + '/invocations/{invocationId}']!.get!.responses['200']!.content[
    'application/json'
  ].examples.invocation!.value as { invocation: Record<string, unknown> }

  return { file, directory, doc, prefix, requests, ajv, compileBody, compileNamed, invocationExample }
}
