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

export const file = 'contracts/mp-005/openapi.json'
export const raw = readFileSync(file, 'utf8')
export const doc = JSON.parse(raw) as {
  info: { version: string }
  components: { schemas: Record<string, object> }
  paths: Record<string, Record<string, Operation>>
}
const contractId = 'https://contract.local/mp-005/openapi.json'
export const ajv = new Ajv2020({ formats: fullFormats, allErrors: true, strict: false })
ajv.addSchema({ $id: contractId, components: doc.components })
let inlineCount = 0

export function compileNamed(name: string) {
  return ajv.compile({ $ref: `${contractId}#/components/schemas/${name}` })
}

export function compileBody(schema: object) {
  inlineCount += 1
  const id = `https://contract.local/mp-005/inline-${inlineCount}.json`
  ajv.addSchema({ $id: id, components: doc.components, ...schema })
  return ajv.compile({ $ref: id })
}

export const invocationExample = doc.paths['/v1/models/invocations/{invocationId}']!.get!.responses['200']!
  .content['application/json'].examples.invocation!.value as { invocation: Record<string, unknown> }
