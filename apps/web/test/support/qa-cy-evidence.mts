import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { qaCyEvidenceDir } from './qa-cy-web-services.mts'

export async function qaShot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(qaCyEvidenceDir, { recursive: true })
  await page.screenshot({ path: resolve(qaCyEvidenceDir, name), fullPage: true })
}

export function redactQa(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactQa)
  if (value === null || typeof value !== 'object') return value
  const output: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (/token|authorization|grant|signature|secret|password|cookie/iu.test(key)) continue
    output[key] = redactQa(entry)
  }
  return output
}

export async function writeQaReport(name: string, report: Record<string, unknown>): Promise<void> {
  await mkdir(qaCyEvidenceDir, { recursive: true })
  await writeFile(resolve(qaCyEvidenceDir, name), `${JSON.stringify(redactQa(report), null, 2)}\n`)
}
