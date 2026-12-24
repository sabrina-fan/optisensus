import { dirname } from 'node:path'
import { assertNoSecrets, ensureDir, writeJson, type JsonRecord } from './safety.mts'

export async function writeSafeEvidence(
  path: string,
  payload: JsonRecord,
  secrets: readonly string[],
): Promise<string> {
  const text = JSON.stringify(payload, null, 2)
  assertNoSecrets(text, secrets)
  await ensureDir(dirname(path), 0o755)
  await writeJson(path, payload, 0o644)
  return path
}
