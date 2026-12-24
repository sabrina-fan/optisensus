import SwaggerParser from '@apidevtools/swagger-parser'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'
import { createContractValidators } from '../frame-baseline/receipts.mts'

import type { OpenApiDocument } from '../frame-baseline/receipts.mts'

export const EXPECTED_V010_SHA256 = '1d9466932d9f5bd00bc6104e1d1150226799fdeaf2e0f1af96f4c3441598a512'
export const localPath = 'contracts/mp-003/openapi.json'
export const doc = (await SwaggerParser.validate(localPath, {
  resolve: { external: false },
})) as unknown as OpenApiDocument
export const ajv = new Ajv2020({ formats: fullFormats, allErrors: true })
export const validators = createContractValidators(ajv, doc)
export const submitExample = docExample('FrameRequest', 'timestamp')
export const context = (submitExample as { context: object }).context

export function docExample(schema: string, name: string): Record<string, unknown> {
  const paths = doc.paths as unknown as {
    '/v1/media/frame-jobs': {
      post: {
        requestBody: {
          content: { 'application/json': { examples: Record<string, { value: Record<string, unknown> }> } }
        }
      }
    }
  }
  void schema
  return structuredClone(
    paths['/v1/media/frame-jobs'].post.requestBody.content['application/json'].examples[name]!.value,
  )
}
