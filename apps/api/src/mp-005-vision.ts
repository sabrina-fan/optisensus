import { accessFail } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import { hasExactKeys, isRecord, matchesPattern, MP005_PATTERNS } from './mp-005-contract-base.js'
import { parseInvocationBody } from './mp-005-contract.js'
import { resolveAuthorizedSample, type SampleScope } from './mp-005-sample.js'

function invalid(): never {
  accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
}

function reference(entry: unknown) {
  if (!isRecord(entry) || !hasExactKeys(entry, ['assetId', 'versionId'])) invalid()
  const { assetId, versionId } = entry
  if (
    !matchesPattern(assetId, MP005_PATTERNS.profileKey) ||
    !matchesPattern(versionId, MP005_PATTERNS.profileKey)
  )
    invalid()
  return { assetId, versionId }
}

function readText(message: unknown, role: 'user' | 'system'): string {
  if (!isRecord(message) || !hasExactKeys(message, ['role', 'content']) || message.role !== role) invalid()
  const { content } = message
  if (typeof content !== 'string' || !content.trim() || /[\uD800-\uDFFF]/u.test(content)) invalid()
  return content
}

function readMessages(messages: unknown) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 2) invalid()
  const system = messages.length === 2 ? readText(messages[0], 'system') : undefined
  const text = readText(messages.at(-1), 'user')
  if (Buffer.byteLength(system ?? '') + Buffer.byteLength(text) > 128 * 1024) invalid()
  return { system, text }
}

export function parseVisionBody(body: unknown) {
  if (!isRecord(body)) invalid()
  const { references, ...request } = body
  const model = parseInvocationBody(request)
  if (!model || model.purpose !== 'text.generate' || !hasExactKeys(model.input, ['messages'])) invalid()
  if (!Array.isArray(references) || references.length < 1 || references.length > 8) invalid()
  return { model, ...readMessages(model.input.messages), references: references.map(reference) }
}

export async function resolveVisionInput(
  store: AssetStore,
  scope: SampleScope,
  request: ReturnType<typeof parseVisionBody>,
) {
  const images = await Promise.all(
    request.references.map(async ({ assetId, versionId }) => {
      const sample = await resolveAuthorizedSample(store, scope, assetId, versionId)
      if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(sample.mediaType)) invalid()
      if (!MP005_PATTERNS.digest.test(sample.digest)) invalid()
      return { type: 'image_asset', sample }
    }),
  )
  const content = [{ type: 'text', text: request.text }, ...images]
  return {
    messages: [
      ...(request.system === undefined ? [] : [{ role: 'system', content: request.system }]),
      { role: 'user', content },
    ],
  }
}
