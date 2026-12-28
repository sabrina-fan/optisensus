import assert from 'node:assert/strict'

// 仅比较 HTTP JSON。下载授权在取快照时兑换为摘要，不存授权 URL。
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable)
  if (!value || typeof value !== 'object') return value
  const preview = 'purpose' in value && value.purpose === 'preview' && 'versionId' in value
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) =>
          !(preview && key === 'url') && !['updatedAt', 'generatedAt', 'expiresAt', 'issuedAt'].includes(key),
      )
      .map(([key, field]) => [key, stable(field)]),
  )
}

export function assertUnchanged(before: unknown, after: unknown, label: string) {
  assert.deepEqual(stable(after), stable(before), label)
}
